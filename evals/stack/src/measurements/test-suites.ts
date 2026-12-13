import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Metrics } from '../domain/metric-factory.ts';
import { type Metric, type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest, TestLayer } from '../domain/stack.ts';
import { CommandSteps } from './command-steps.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';
import { TestReportParserRegistry } from './test-report-parsers.ts';

const LAYERS: readonly TestLayer[] = ['typecheck', 'unit', 'integration', 'e2e'];

/** Runs each stack's own test suites; counts tests and times them per layer. */
export class TestSuitesMeasurement implements Measurement {
  readonly id = 'test-suites';
  readonly title = 'Existing test suites';
  readonly phase = 'isolated' as const;
  readonly method = 'Each suite the stack declares is run once with its own command; wall time is from spawn to exit. Test counts come from machine-readable reports (go test -json, jest/vitest JSON) or the runner\'s summary line. Go counts include subtests (one per table case).';
  readonly sources = [{ title: 'Mike Cohn, the test pyramid (Martin Fowler, The Practical Test Pyramid)', url: 'https://martinfowler.com/articles/practical-test-pyramid.html' }];
  readonly notes: readonly string[] = [];
  readonly #parsers: TestReportParserRegistry;

  constructor(parsers = TestReportParserRegistry.default()) {
    this.#parsers = parsers;
  }

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    if (stack.testSuites.length === 0) return StackOutcomes.skipped('stack declares no test suites');
    const reportDir = join(context.workDir, 'test-reports', stack.id);
    await mkdir(reportDir, { recursive: true });
    const metrics: Metric[] = [];
    const notes: string[] = [];
    const perLayer = new Map<TestLayer, { tests: number; ms: number }>();
    const detail = [];
    for (const [index, suite] of stack.testSuites.entries()) {
      const reportFile = join(reportDir, `${index}-${suite.name.replace(/[^a-z0-9]+/gi, '-')}.json`);
      const command = CommandSteps.resolve(suite.command, { REPORT_FILE: reportFile, WORK_DIR: context.workDir });
      context.log(`  ${stack.id} ${suite.name}`);
      const result = await context.commands.run(command);
      const counts = await this.#parsers.get(suite.parser).parse(result, reportFile);
      const ok = result.exitCode === 0;
      const seconds = result.durationMs / 1000;
      const label = `${suite.layer}: ${suite.name}`;
      metrics.push(Metrics.value(`${index}.${suite.name}.result`, `${label}: result`, '', ok ? 'pass' : `FAIL (exit ${result.exitCode})`));
      metrics.push(Metrics.value(`${index}.${suite.name}.tests`, `${label}: tests`, 'tests', counts ? counts.total : null));
      metrics.push(Metrics.value(`${index}.${suite.name}.time`, `${label}: wall time`, 's', seconds));
      if (!ok) notes.push(`${suite.name} failed:\n${(result.stderr || result.stdout).trim().split('\n').slice(-8).join('\n')}`);
      if (counts && counts.failed > 0) notes.push(`${suite.name}: ${counts.failed} failed tests`);
      const layer = perLayer.get(suite.layer) ?? { tests: 0, ms: 0 };
      perLayer.set(suite.layer, { tests: layer.tests + (counts?.total ?? 0), ms: layer.ms + result.durationMs });
      detail.push({ suite: suite.name, layer: suite.layer, exitCode: result.exitCode, durationMs: result.durationMs, counts });
    }
    for (const layer of LAYERS) {
      const totals = perLayer.get(layer);
      if (!totals) continue;
      metrics.push(Metrics.value(`layer.${layer}.tests`, `Layer ${layer}: tests`, 'tests', totals.tests));
      metrics.push(Metrics.value(`layer.${layer}.time`, `Layer ${layer}: wall time`, 's', totals.ms / 1000));
    }
    return StackOutcomes.ok(metrics, [...notes, ...stack.annotations(this.id)], detail);
  }
}

import { CaseLoader, ConformanceRunner, FetchHttpClient } from '../../../../conformance/runner/src/index.ts';
import { Metrics } from '../domain/metric-factory.ts';
import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';

/** Runs the shared HTTP conformance cases against the live server. */
export class FunctionalParityMeasurement implements Measurement {
  readonly id = 'functional-parity';
  readonly title = 'Functional parity (HTTP conformance suite)';
  readonly phase = 'live' as const;
  readonly method = 'The hub conformance runner (conformance/runner) sends every case in conformance/cases to the running stack, after the fixture is loaded; a case passes when every step matches.';
  readonly sources = [{ title: 'Martin Fowler, ContractTest', url: 'https://martinfowler.com/bliki/ContractTest.html' }];
  readonly notes: readonly string[] = [];

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const cases = await new CaseLoader().loadDirectory(context.settings.casesDir);
    const runner = new ConformanceRunner(new FetchHttpClient(), { baseUrl: stack.baseUrl, adminToken: stack.adminToken, environment: {} });
    const report = await runner.run(cases);
    const failedNames = report.cases.filter((c) => !c.passed).map((c) => c.name);
    return StackOutcomes.ok(
      [
        Metrics.value('passed', 'Cases passed', 'cases', report.passed),
        Metrics.value('total', 'Cases run', 'cases', report.cases.length),
        Metrics.value('duration', 'Suite wall time', 'ms', Math.round(report.durationMs)),
      ],
      failedNames.length > 0 ? [`Failed cases: ${failedNames.join('; ')}`] : [],
      { failed: failedNames },
    );
  }
}

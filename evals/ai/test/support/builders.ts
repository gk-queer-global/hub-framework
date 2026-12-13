import { ChangeSummary } from '../../src/domain/change-summary.ts';
import { CommandOutcome, CommandSequenceOutcome } from '../../src/domain/command-outcome.ts';
import { GradeResult } from '../../src/domain/grade-result.ts';
import { StackId, TaskId } from '../../src/domain/identifiers.ts';
import { SolverMetrics } from '../../src/domain/solver-metrics.ts';
import { SuiteOutcome } from '../../src/domain/suite-outcome.ts';

/** A command sequence that succeeded or failed. */
export const sequence = (ok: boolean, label = 'step'): CommandSequenceOutcome =>
  new CommandSequenceOutcome([new CommandOutcome({ label, command: label, exitCode: ok ? 0 : 1, durationMs: 5, output: ok ? 'ok' : 'boom' })]);

/** A suite where the listed files pass and the rest fail. */
export const suite = (label: string, files: Record<string, boolean>): SuiteOutcome =>
  SuiteOutcome.fromReport(label, {
    cases: Object.entries(files).map(([file, passed]) => ({
      file,
      name: file,
      passed,
      steps: [{ name: 'only step', passed, mismatches: passed ? [] : [{ path: 'status', message: 'expected 200, got 404' }] }],
    })),
  });

export interface ResultParts {
  stack?: string;
  task?: string;
  build?: boolean;
  hidden?: Record<string, boolean>;
  original?: Record<string, boolean>;
  ownTests?: boolean;
  solver?: SolverMetrics;
}

/** A grade result built from simple parts; defaults describe a resolved attempt. */
export const result = (parts: ResultParts = {}): GradeResult =>
  new GradeResult({
    stack: StackId.of(parts.stack ?? 'a'),
    task: TaskId.of(parts.task ?? 'add-field'),
    workspace: '/tmp/workspace',
    gradedAt: new Date('2026-12-13T00:00:00Z'),
    build: sequence(parts.build ?? true, 'build'),
    failToPass: suite('hidden', parts.hidden ?? { '01-hidden.yaml': true }),
    passToPass: suite('original', parts.original ?? { '01-health.yaml': true, '08-search-and-filter.yaml': true }),
    ownTests: sequence(parts.ownTests ?? true, 'own tests'),
    change: new ChangeSummary({ filesChanged: 2, insertions: 10, deletions: 1, files: ['a.go', 'b.go'] }),
    timings: { buildMs: 1, startMs: 2, conformanceMs: 3, ownTestsMs: 4, totalMs: 10 },
    ...(parts.solver ? { solver: parts.solver } : {}),
  });

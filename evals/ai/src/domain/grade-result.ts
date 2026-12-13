import { ChangeSummary } from './change-summary.ts';
import { CommandSequenceOutcome } from './command-outcome.ts';
import { StackId, TaskId } from './identifiers.ts';
import { SolverMetrics } from './solver-metrics.ts';
import { SuiteOutcome } from './suite-outcome.ts';

/** Format version of the result JSON; bump it when a field changes meaning. */
export const GRADE_RESULT_FORMAT = 1;

/** Wall-clock time of each grading phase, in milliseconds. */
export interface GradeTimings {
  readonly buildMs: number;
  readonly startMs: number;
  readonly conformanceMs: number;
  readonly ownTestsMs: number;
  readonly totalMs: number;
}

export interface GradeResultInit {
  readonly stack: StackId;
  readonly task: TaskId;
  readonly workspace: string;
  readonly gradedAt: Date;
  readonly build: CommandSequenceOutcome;
  /** Hidden cases written for the task: must go from failing to passing. */
  readonly failToPass: SuiteOutcome;
  /** The original conformance cases: must keep passing. */
  readonly passToPass: SuiteOutcome;
  /** The stack's own test suites. */
  readonly ownTests: CommandSequenceOutcome;
  readonly change: ChangeSummary;
  readonly timings: GradeTimings;
  readonly solver?: SolverMetrics;
}

/**
 * The outcome of grading one solved workspace. `resolved` follows SWE-bench:
 * the build works, every FAIL_TO_PASS case passes, every PASS_TO_PASS case
 * still passes, and (stricter than SWE-bench, because the stacks ship their
 * own suites) the stack's own tests pass. Each part is also kept on its own.
 */
export class GradeResult {
  readonly stack: StackId;
  readonly task: TaskId;
  readonly workspace: string;
  readonly gradedAt: Date;
  readonly build: CommandSequenceOutcome;
  readonly failToPass: SuiteOutcome;
  readonly passToPass: SuiteOutcome;
  readonly ownTests: CommandSequenceOutcome;
  readonly change: ChangeSummary;
  readonly timings: GradeTimings;
  readonly solver: SolverMetrics;

  constructor(init: GradeResultInit) {
    this.stack = init.stack;
    this.task = init.task;
    this.workspace = init.workspace;
    this.gradedAt = init.gradedAt;
    this.build = init.build;
    this.failToPass = init.failToPass;
    this.passToPass = init.passToPass;
    this.ownTests = init.ownTests;
    this.change = init.change;
    this.timings = init.timings;
    this.solver = init.solver ?? SolverMetrics.EMPTY;
  }

  get resolved(): boolean {
    return this.build.succeeded && this.failToPass.allPassed && this.passToPass.allPassed && this.ownTests.succeeded;
  }

  /** The same result with the solver's own measurements attached. */
  withSolver(solver: SolverMetrics): GradeResult {
    return new GradeResult({ ...this, solver });
  }

  /** One line for a terminal. */
  summary(): string {
    const mark = (ok: boolean): string => (ok ? 'pass' : 'FAIL');
    return [
      `${this.resolved ? 'RESOLVED' : 'UNRESOLVED'} stack ${this.stack} task ${this.task}`,
      `build ${mark(this.build.succeeded)}`,
      `FAIL_TO_PASS ${this.failToPass.passedCount}/${this.failToPass.total}`,
      `PASS_TO_PASS ${this.passToPass.passedCount}/${this.passToPass.total}`,
      `own tests ${mark(this.ownTests.succeeded)}`,
      `${Math.round(this.timings.totalMs / 1000)} s`,
    ].join(' | ');
  }

  toJSON(): Record<string, unknown> {
    return {
      format: GRADE_RESULT_FORMAT,
      stack: this.stack.value,
      task: this.task.value,
      resolved: this.resolved,
      parts: {
        build: this.build.succeeded,
        failToPass: this.failToPass.allPassed,
        passToPass: this.passToPass.allPassed,
        ownTests: this.ownTests.succeeded,
      },
      workspace: this.workspace,
      gradedAt: this.gradedAt.toISOString(),
      timings: this.timings,
      change: this.change.toJSON(),
      solver: this.solver.toJSON(),
      build: this.build.toJSON(),
      failToPass: this.failToPass.toJSON(),
      passToPass: this.passToPass.toJSON(),
      ownTests: this.ownTests.toJSON(),
    };
  }

  static fromJSON(json: unknown): GradeResult {
    const raw = json as Record<string, unknown>;
    if (raw['format'] !== GRADE_RESULT_FORMAT) throw new Error(`unsupported grade result format ${String(raw['format'])}`);
    return new GradeResult({
      stack: StackId.of(String(raw['stack'])),
      task: TaskId.of(String(raw['task'])),
      workspace: String(raw['workspace']),
      gradedAt: new Date(String(raw['gradedAt'])),
      build: CommandSequenceOutcome.fromJSON(raw['build']),
      failToPass: SuiteOutcome.fromJSON(raw['failToPass']),
      passToPass: SuiteOutcome.fromJSON(raw['passToPass']),
      ownTests: CommandSequenceOutcome.fromJSON(raw['ownTests']),
      change: ChangeSummary.fromJSON(raw['change']),
      timings: raw['timings'] as GradeTimings,
      solver: SolverMetrics.fromJSON(raw['solver']),
    });
  }
}

import type { CommandSequenceOutcome } from '../domain/command-outcome.ts';
import type { StackId } from '../domain/identifiers.ts';
import type { TaskDefinition } from '../tasks/task-definition.ts';

/** A server started from a built workspace. */
export interface RunningServer {
  readonly baseUrl: string;
  /** What the server printed, for failure reports. */
  readonly output: string;
  stop(): Promise<void>;
}

export interface StartOptions {
  readonly port: number;
  readonly adminToken: string;
}

/** A workspace ready for a solver. */
export interface PreparedWorkspace {
  readonly dir: string;
  readonly baselineCommit: string;
  /** Workspace-relative path of the instructions the solver reads. */
  readonly briefPath: string;
}

/**
 * Port: everything the harness needs from one prototype. `scratchDir` is a
 * folder the grader owns for the duration of one grading run (binaries,
 * databases); the adapter may write there and nowhere outside the workspace.
 */
export interface StackAdapter {
  readonly id: StackId;
  readonly name: string;
  /** Where the stack's code comes from (repository and pinned ref). */
  describeSource(): string;
  /** Markdown for TASK.md: how a solver builds, runs and tests this stack. */
  workspaceGuide(): string;
  /**
   * Copies the stack's code into `dir` as a fresh git repository without the
   * evals folder or any hidden case, applies the task's seeded bug, writes
   * TASK.md and commits that as the baseline.
   */
  prepareWorkspace(task: TaskDefinition, dir: string): Promise<PreparedWorkspace>;
  build(dir: string, scratchDir: string): Promise<CommandSequenceOutcome>;
  /** Starts a fresh server with an empty database; resolves once it answers `/health`. */
  start(dir: string, scratchDir: string, options: StartOptions): Promise<RunningServer>;
  /** Runs the stack's existing test suites. */
  runOwnTests(dir: string): Promise<CommandSequenceOutcome>;
}

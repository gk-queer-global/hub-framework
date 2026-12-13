import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommandSequenceOutcome } from '../domain/command-outcome.ts';
import { GradeResult } from '../domain/grade-result.ts';
import type { SuiteOutcome } from '../domain/suite-outcome.ts';
import { ServerStartError } from '../process/background-process.ts';
import type { CaseSuite } from '../conformance/case-suite.ts';
import type { RunningServer, StackAdapter } from '../stacks/stack-adapter.ts';
import type { TaskDefinition } from '../tasks/task-definition.ts';
import type { ChangeInspector } from './change-inspector.ts';

export interface GradeOptions {
  readonly port: number;
  /** Defaults to a fresh random token per run. */
  readonly adminToken?: string;
  /** Skip the stack's own tests (for quick local checks; never for scored runs). */
  readonly skipOwnTests?: boolean;
}

interface SuitesOutcome {
  readonly failToPass: SuiteOutcome;
  readonly passToPass: SuiteOutcome;
  readonly startMs: number;
  readonly conformanceMs: number;
}

/** Progress lines for a person watching a long run. */
export type ProgressListener = (message: string) => void;

/**
 * Grades one workspace for one task on one stack:
 * 1. measure the solver's change against the baseline commit;
 * 2. build; 3. start a fresh server (empty database);
 * 4. run the task's hidden cases (FAIL_TO_PASS) first, then the original
 *    contract cases (PASS_TO_PASS), against that one server;
 * 5. stop it and run the stack's own test suites.
 * The hidden cases run first on the empty database because some of them
 * (the stats endpoint) assert exact counts.
 */
export class Grader {
  readonly #stack: StackAdapter;
  readonly #original: CaseSuite;
  readonly #changes: ChangeInspector;
  readonly #progress: ProgressListener;

  constructor(stack: StackAdapter, original: CaseSuite, changes: ChangeInspector, progress: ProgressListener = () => {}) {
    this.#stack = stack;
    this.#original = original;
    this.#changes = changes;
    this.#progress = progress;
  }

  async grade(task: TaskDefinition, hidden: CaseSuite, workspaceDir: string, options: GradeOptions): Promise<GradeResult> {
    const started = performance.now();
    const gradedAt = new Date();
    const adminToken = options.adminToken ?? `grade-${randomBytes(12).toString('hex')}`;
    const scratch = await mkdtemp(join(tmpdir(), `evals-grade-${this.#stack.id}-`));
    try {
      const change = await this.#changes.inspect(workspaceDir);
      this.#progress(`building ${this.#stack.id}`);
      const buildStarted = performance.now();
      const build = await this.#stack.build(workspaceDir, scratch);
      const buildMs = performance.now() - buildStarted;

      const conformance = build.succeeded
        ? await this.#runSuites(hidden, workspaceDir, scratch, options.port, adminToken)
        : this.#notRun(hidden, `build failed (${build.failedLabels.join(', ')})`);

      let ownTests: CommandSequenceOutcome;
      const ownStarted = performance.now();
      if (options.skipOwnTests) {
        ownTests = new CommandSequenceOutcome([]);
      } else {
        this.#progress(`running ${this.#stack.id} own tests`);
        ownTests = await this.#stack.runOwnTests(workspaceDir);
      }
      const ownTestsMs = performance.now() - ownStarted;

      return new GradeResult({
        stack: this.#stack.id,
        task: task.id,
        workspace: workspaceDir,
        gradedAt,
        build,
        failToPass: conformance.failToPass,
        passToPass: conformance.passToPass,
        ownTests,
        change,
        timings: {
          buildMs: Math.round(buildMs),
          startMs: Math.round(conformance.startMs),
          conformanceMs: Math.round(conformance.conformanceMs),
          ownTestsMs: Math.round(ownTestsMs),
          totalMs: Math.round(performance.now() - started),
        },
      });
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /** Starts a fresh server and runs the hidden cases, then the originals, against it. */
  async #runSuites(hidden: CaseSuite, workspaceDir: string, scratch: string, port: number, adminToken: string): Promise<SuitesOutcome> {
    this.#progress(`starting ${this.#stack.id} on port ${port}`);
    const startStarted = performance.now();
    let server: RunningServer;
    try {
      server = await this.#stack.start(workspaceDir, scratch, { port, adminToken });
    } catch (error) {
      const output = error instanceof ServerStartError ? `\n${error.output.slice(-1500)}` : '';
      return { ...this.#notRun(hidden, `server did not start: ${error instanceof Error ? error.message : String(error)}${output}`), startMs: performance.now() - startStarted };
    }
    const startMs = performance.now() - startStarted;
    const conformanceStarted = performance.now();
    try {
      this.#progress('running hidden cases, then original cases');
      const failToPass = (await hidden.run(server.baseUrl, adminToken)).outcome;
      const passToPass = (await this.#original.run(server.baseUrl, adminToken)).outcome;
      return { failToPass, passToPass, startMs, conformanceMs: performance.now() - conformanceStarted };
    } finally {
      await server.stop();
    }
  }

  #notRun(hidden: CaseSuite, reason: string): SuitesOutcome {
    return { failToPass: hidden.notRun(reason), passToPass: this.#original.notRun(reason), startMs: 0, conformanceMs: 0 };
  }
}

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChangeSummary } from '../domain/change-summary.ts';
import type { CommandOutcome } from '../domain/command-outcome.ts';
import type { CommandSpec, ProcessRunner } from '../process/process-runner.ts';

/** Raised when a git operation on a workspace fails. */
export class WorkspaceGitError extends Error {
  constructor(message: string, outcome: CommandOutcome) {
    super(`${message}: ${outcome.command}\n${outcome.outputTail}`);
    this.name = 'WorkspaceGitError';
  }
}

/** Tag on the commit a solver starts from. */
export const BASELINE_TAG = 'eval-baseline';

const IDENTITY = ['-c', 'user.name=hub-ai-evals', '-c', 'user.email=hub-ai-evals@localhost', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];

/**
 * A solver's workspace as a git repository: one baseline commit (tagged
 * {@link BASELINE_TAG}) holding the stack's code, the seeded bug if any and
 * TASK.md, so the solver's change is exactly the diff against that tag.
 */
export class GitWorkspace {
  readonly dir: string;
  readonly #runner: ProcessRunner;

  constructor(runner: ProcessRunner, dir: string) {
    this.#runner = runner;
    this.dir = dir;
  }

  /** Applies a patch to the working tree (before the baseline commit). */
  async applyPatch(patchFile: string): Promise<void> {
    await this.#git('apply seeded bug', ['apply', '--whitespace=nowarn', patchFile]);
  }

  /**
   * Creates the repository and stages every file currently in the folder,
   * ignored or not. Call it right after exporting the source and before
   * adding dependencies, so source files that happen to match an ignore
   * rule (such as an inlined submodule's `target/` folders) are still tracked.
   */
  async initTrackingEverything(): Promise<void> {
    await this.#git('git init', ['init', '-q', '-b', 'main']);
    await this.#git('git add -f', ['add', '-f', '-A', '.']);
  }

  /** Stages the remaining changes (respecting ignore rules) and makes the single baseline commit. */
  async commitBaseline(message: string): Promise<string> {
    await this.#git('git add', ['add', '-A']);
    await this.#git('git commit', [...IDENTITY, 'commit', '-q', '--no-verify', '-m', message]);
    await this.#git('git tag', [...IDENTITY, 'tag', BASELINE_TAG]);
    return this.baselineCommit();
  }

  async baselineCommit(): Promise<string> {
    const tagged = await this.#runner.run(this.#spec('git rev-parse', ['rev-parse', '--verify', '--quiet', `${BASELINE_TAG}^{commit}`]));
    if (tagged.succeeded) return tagged.outputTail.trim();
    const root = await this.#git('git rev-list', ['rev-list', '--max-parents=0', 'HEAD']);
    return root.outputTail.trim().split('\n').pop() ?? '';
  }

  /**
   * The solver's change, committed or not, against the baseline: staged into
   * a throwaway index (seeded from the baseline tree) so the solver's own
   * index is left alone.
   */
  async changeSummary(): Promise<ChangeSummary> {
    const baseline = await this.baselineCommit();
    const scratch = await mkdtemp(join(tmpdir(), 'evals-index-'));
    try {
      const env = { GIT_INDEX_FILE: join(scratch, 'index') };
      // Start from the baseline tree so files tracked despite an ignore rule stay tracked.
      await this.#git('git read-tree (scratch index)', ['read-tree', baseline], env);
      await this.#git('git add (scratch index)', ['add', '-A'], env);
      const stat = await this.#git('git diff --shortstat', ['diff', '--cached', '--shortstat', baseline], env);
      const names = await this.#git('git diff --name-only', ['-c', 'core.quotepath=off', 'diff', '--cached', '--name-only', baseline], env);
      return ChangeSummary.parseShortStat(stat.outputTail, names.outputTail.split('\n').filter((line) => line.trim() !== ''));
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  #spec(label: string, args: readonly string[], env?: Record<string, string>): CommandSpec {
    return { label, command: 'git', args: ['-C', this.dir, ...args], cwd: this.dir, env: { GIT_TERMINAL_PROMPT: '0', ...env } };
  }

  async #git(label: string, args: readonly string[], env?: Record<string, string>): Promise<CommandOutcome> {
    const outcome = await this.#runner.run(this.#spec(label, args, env));
    if (!outcome.succeeded) throw new WorkspaceGitError(label, outcome);
    return outcome;
  }
}

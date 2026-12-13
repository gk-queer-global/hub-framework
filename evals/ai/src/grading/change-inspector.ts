import { ChangeSummary } from '../domain/change-summary.ts';
import type { ProcessRunner } from '../process/process-runner.ts';
import { GitWorkspace } from '../workspace/git-workspace.ts';

/** Port: measures what the solver changed in a workspace. */
export interface ChangeInspector {
  inspect(dir: string): Promise<ChangeSummary>;
}

/** Diffs the working tree against the workspace's baseline tag. */
export class GitChangeInspector implements ChangeInspector {
  readonly #runner: ProcessRunner;

  constructor(runner: ProcessRunner) {
    this.#runner = runner;
  }

  inspect(dir: string): Promise<ChangeSummary> {
    return new GitWorkspace(this.#runner, dir).changeSummary();
  }
}

/** For targets that are not git workspaces (reference servers). */
export class NoChangeInspector implements ChangeInspector {
  async inspect(): Promise<ChangeSummary> {
    return ChangeSummary.NONE;
  }
}

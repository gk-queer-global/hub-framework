import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StackId } from '../domain/identifiers.ts';
import type { ProcessRunner } from '../process/process-runner.ts';
import { TaskBrief } from '../tasks/task-brief.ts';
import type { TaskDefinition } from '../tasks/task-definition.ts';
import type { DependencyProvisioner } from '../workspace/dependency-provisioner.ts';
import { GitWorkspace } from '../workspace/git-workspace.ts';
import type { SourceTree } from '../workspace/source-tree.ts';
import type { PreparedWorkspace } from './stack-adapter.ts';

/** Raised when a workspace folder is not empty. */
export class WorkspaceNotEmptyError extends Error {
  constructor(dir: string) {
    super(`${dir} already exists and is not empty; prepare needs a new or empty folder`);
    this.name = 'WorkspaceNotEmptyError';
  }
}

/** The stack-specific ingredients of a workspace. */
export interface WorkspaceRecipe {
  readonly stack: StackId;
  readonly source: SourceTree;
  readonly dependencies: DependencyProvisioner;
  /** Markdown "how to build, run and test" for TASK.md. */
  readonly guide: string;
  /** Workspace-relative folder of the original contract cases (named in TASK.md). */
  readonly contractCasesPath: string;
  /** Runs after the seeded bug is applied, before the baseline commit (for example to build a library). */
  readonly afterPrepare?: (dir: string) => Promise<void>;
}

/**
 * The common preparation sequence for every stack: export the code, put
 * dependencies in place, apply the seeded bug, run the stack's own
 * after-step, write TASK.md and commit the baseline.
 */
export class WorkspacePreparer {
  static readonly BRIEF_FILE = 'TASK.md';
  readonly #runner: ProcessRunner;

  constructor(runner: ProcessRunner) {
    this.#runner = runner;
  }

  async prepare(recipe: WorkspaceRecipe, task: TaskDefinition, dir: string): Promise<PreparedWorkspace> {
    await assertEmpty(dir);
    await recipe.source.exportTo(dir);
    const workspace = new GitWorkspace(this.#runner, dir);
    await workspace.initTrackingEverything();
    await recipe.dependencies.provision(dir);
    const bug = task.seededBugFor(recipe.stack);
    if (bug !== undefined) await workspace.applyPatch(bug);
    if (recipe.afterPrepare) await recipe.afterPrepare(dir);
    await writeFile(join(dir, WorkspacePreparer.BRIEF_FILE), new TaskBrief(task, recipe.stack, recipe.guide, recipe.contractCasesPath).render(), 'utf8');
    const baselineCommit = await workspace.commitBaseline(`Baseline for task ${task.id}`);
    return { dir, baselineCommit, briefPath: WorkspacePreparer.BRIEF_FILE };
  }
}

const assertEmpty = async (dir: string): Promise<void> => {
  try {
    if ((await readdir(dir)).length > 0) throw new WorkspaceNotEmptyError(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
};

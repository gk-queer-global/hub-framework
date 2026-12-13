import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommandOutcome } from '../domain/command-outcome.ts';
import type { ProcessRunner } from '../process/process-runner.ts';

/** Raised when a source cannot be exported. */
export class SourceExportError extends Error {
  constructor(message: string, outcome?: CommandOutcome) {
    super(outcome ? `${message}\n${outcome.command}\n${outcome.outputTail}` : message);
    this.name = 'SourceExportError';
  }
}

/** Port: a tree of source files that can be written into a fresh folder. */
export interface SourceTree {
  /** One line naming where the files come from, for TASK.md and results. */
  describe(): string;
  exportTo(dir: string): Promise<void>;
}

/**
 * The files of a git repository at a pinned ref, without its history, via
 * `git archive`. Paths in `exclude` (top-level pathspecs such as `evals`)
 * are left out, which is how the hidden cases stay out of a workspace.
 */
export class GitArchiveSource implements SourceTree {
  readonly #runner: ProcessRunner;
  readonly #repo: string;
  readonly #ref: string;
  readonly #exclude: readonly string[];

  constructor(runner: ProcessRunner, options: { repo: string; ref: string; exclude?: readonly string[] }) {
    this.#runner = runner;
    this.#repo = options.repo;
    this.#ref = options.ref;
    this.#exclude = Object.freeze([...(options.exclude ?? [])]);
  }

  describe(): string {
    return `${this.#repo} at ${this.#ref}${this.#exclude.length ? ` (without ${this.#exclude.join(', ')})` : ''}`;
  }

  async exportTo(dir: string): Promise<void> {
    await mkdir(dir, { recursive: true });
    const scratch = await mkdtemp(join(tmpdir(), 'evals-archive-'));
    try {
      const tar = join(scratch, 'tree.tar');
      const pathspecs = ['.', ...this.#exclude.map((path) => `:(exclude)${path}`)];
      await this.#must({ label: 'git archive', command: 'git', args: ['-C', this.#repo, 'archive', '--format=tar', '-o', tar, this.#ref, '--', ...pathspecs], cwd: this.#repo });
      await this.#must({ label: 'tar extract', command: 'tar', args: ['-xf', tar, '-C', dir], cwd: dir });
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /** The commit a submodule path points to in this source's ref (`git ls-tree`). */
  async submoduleCommit(path: string): Promise<string> {
    const outcome = await this.#runner.run({ label: 'git ls-tree', command: 'git', args: ['-C', this.#repo, 'ls-tree', this.#ref, path], cwd: this.#repo });
    const match = /^160000 commit ([0-9a-f]{40})\t/m.exec(outcome.outputTail);
    if (!outcome.succeeded || !match?.[1]) throw new SourceExportError(`${path} is not a submodule in ${this.describe()}`, outcome);
    return match[1];
  }

  get repo(): string {
    return this.#repo;
  }

  async #must(spec: Parameters<ProcessRunner['run']>[0]): Promise<void> {
    const outcome = await this.#runner.run(spec);
    if (!outcome.succeeded) throw new SourceExportError(`${spec.label} failed for ${this.describe()}`, outcome);
  }
}

/**
 * A repository with submodules, exported as one plain tree: the parent at
 * its ref, then each submodule at the commit the parent records, written
 * into its path as ordinary files (so a solver can edit them and the
 * workspace's single git history sees the change).
 */
export class GitTreeWithSubmodules implements SourceTree {
  readonly #runner: ProcessRunner;
  readonly #parent: GitArchiveSource;
  readonly #submodules: readonly string[];

  constructor(runner: ProcessRunner, parent: GitArchiveSource, submodules: readonly string[]) {
    this.#runner = runner;
    this.#parent = parent;
    this.#submodules = Object.freeze([...submodules]);
  }

  describe(): string {
    return `${this.#parent.describe()} with submodules ${this.#submodules.join(', ')} inlined`;
  }

  async exportTo(dir: string): Promise<void> {
    await this.#parent.exportTo(dir);
    for (const path of this.#submodules) {
      const commit = await this.#parent.submoduleCommit(path);
      const target = join(dir, path);
      await rm(target, { recursive: true, force: true });
      await new GitArchiveSource(this.#runner, { repo: join(this.#parent.repo, path), ref: commit }).exportTo(target);
    }
    await rm(join(dir, '.gitmodules'), { force: true });
  }
}

import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ProcessRunner } from '../process/process-runner.ts';

/** Raised when dependencies cannot be put in place. */
export class DependencyProvisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DependencyProvisionError';
  }
}

/** Port: puts installed dependencies (never tracked in git) into a workspace. */
export interface DependencyProvisioner {
  describe(): string;
  provision(workspaceDir: string): Promise<void>;
}

/** Environment variable that turns hard links off: `EVALS_COPY_DEPS=1`. */
export const COPY_DEPS_ENV = 'EVALS_COPY_DEPS';

/**
 * Copies an already-installed folder (such as `node_modules`) into the
 * workspace. By default as hard links: fast and no network, and isolated
 * enough because package managers replace files rather than edit them in
 * place. A solver that edits an installed file in place would change the
 * source folder too, so `{ copy: true }` (or `EVALS_COPY_DEPS=1`) makes a
 * full copy instead. Also falls back to a full copy when hard links are
 * not possible (another device).
 */
export class LinkedDirectoryCopy implements DependencyProvisioner {
  readonly #runner: ProcessRunner;
  readonly #from: string;
  readonly #to: string;
  readonly #copy: boolean;

  /** @param to path relative to the workspace root */
  constructor(runner: ProcessRunner, from: string, to: string, options: { copy?: boolean } = {}) {
    this.#runner = runner;
    this.#from = from;
    this.#to = to;
    this.#copy = options.copy ?? process.env[COPY_DEPS_ENV] === '1';
  }

  describe(): string {
    return `${this.#to} ${this.#copy ? 'copied' : 'linked'} from ${this.#from}`;
  }

  async provision(workspaceDir: string): Promise<void> {
    if (!existsSync(this.#from)) {
      throw new DependencyProvisionError(`${this.#from} does not exist; install it first (see evals/ai/README.md, "Setup")`);
    }
    const target = join(workspaceDir, this.#to);
    await rm(target, { recursive: true, force: true });
    await mkdir(dirname(target), { recursive: true });
    if (!this.#copy) {
      const linked = await this.#runner.run({ label: 'cp -al', command: 'cp', args: ['-al', this.#from, target], cwd: workspaceDir });
      if (linked.succeeded) return;
      await rm(target, { recursive: true, force: true });
    }
    const copied = await this.#runner.run({ label: 'cp -a', command: 'cp', args: ['-a', this.#from, target], cwd: workspaceDir });
    if (!copied.succeeded) throw new DependencyProvisionError(`could not copy ${this.#from}: ${copied.outputTail}`);
  }
}

/** Runs provisioners in order. */
export class DependencyPlan implements DependencyProvisioner {
  readonly #steps: readonly DependencyProvisioner[];

  constructor(steps: readonly DependencyProvisioner[]) {
    this.#steps = Object.freeze([...steps]);
  }

  describe(): string {
    return this.#steps.map((step) => step.describe()).join('; ');
  }

  async provision(workspaceDir: string): Promise<void> {
    for (const step of this.#steps) await step.provision(workspaceDir);
  }
}

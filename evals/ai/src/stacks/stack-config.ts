import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { parse } from 'yaml';
import { StackId } from '../domain/identifiers.ts';

/** Raised when stacks.yaml does not have the expected shape. */
export class StackConfigError extends Error {
  constructor(detail: string) {
    super(`stacks.yaml: ${detail}`);
    this.name = 'StackConfigError';
  }
}

/** One stack's entry in stacks.yaml, with paths made absolute. */
export interface StackConfig {
  readonly id: StackId;
  readonly name: string;
  /** Key into the adapter registry (`go-hub`, `cloudflare-worker`). */
  readonly adapter: string;
  readonly repo: string;
  readonly ref: string;
  readonly exclude: readonly string[];
  readonly submodules: readonly string[];
}

/** The whole configuration: stacks plus shared paths. */
export interface HarnessConfig {
  readonly stacks: readonly StackConfig[];
  /** The conformance runner folder (its installed node_modules are linked into workspaces). */
  readonly conformanceRunnerDir: string;
  /** The original contract cases graded as PASS_TO_PASS (the harness's own copy, never the workspace's). */
  readonly originalCasesDir: string;
}

/**
 * Reads stacks.yaml. A stack's repository path can be overridden with the
 * environment variable `EVALS_REPO_<ID>` (for example `EVALS_REPO_B`), so
 * another machine with different checkouts needs no file change.
 */
export class StackConfigLoader {
  readonly #environment: Readonly<Record<string, string | undefined>>;

  constructor(environment: Readonly<Record<string, string | undefined>> = process.env) {
    this.#environment = environment;
  }

  async load(file: string): Promise<HarnessConfig> {
    return this.parse(await readFile(file, 'utf8'), dirname(resolve(file)));
  }

  parse(text: string, baseDir: string): HarnessConfig {
    const root = parse(text) as Record<string, unknown> | null;
    if (!root || typeof root !== 'object') throw new StackConfigError('must be a mapping');
    const stacks = root['stacks'];
    if (!stacks || typeof stacks !== 'object' || Array.isArray(stacks)) throw new StackConfigError('stacks must be a mapping of id to stack');
    const absolute = (path: string): string => (isAbsolute(path) ? path : resolve(baseDir, path));
    const configs = Object.entries(stacks as Record<string, unknown>).map(([key, value]): StackConfig => {
      const entry = (value ?? {}) as Record<string, unknown>;
      const id = StackId.of(key);
      const text = (name: string): string => {
        const item = entry[name];
        if (typeof item !== 'string' || item.trim() === '') throw new StackConfigError(`stacks.${key}.${name} must be a non-empty string`);
        return item;
      };
      const list = (name: string): string[] => {
        const item = entry[name] ?? [];
        if (!Array.isArray(item) || !item.every((element) => typeof element === 'string')) throw new StackConfigError(`stacks.${key}.${name} must be a list of paths`);
        return item as string[];
      };
      const override = this.#environment[`EVALS_REPO_${id.value.toUpperCase().replaceAll('-', '_')}`];
      return {
        id,
        name: text('name'),
        adapter: text('adapter'),
        repo: override && override.trim() !== '' ? absolute(override) : absolute(text('repo')),
        ref: text('ref'),
        exclude: list('exclude'),
        submodules: list('submodules'),
      };
    });
    const path = (name: string): string => {
      const value = root[name];
      if (typeof value !== 'string' || value.trim() === '') throw new StackConfigError(`${name} must be a path`);
      return absolute(value);
    };
    return { stacks: configs, conformanceRunnerDir: path('conformanceRunner'), originalCasesDir: path('originalCases') };
  }
}

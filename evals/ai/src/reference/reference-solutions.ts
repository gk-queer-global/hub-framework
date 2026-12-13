import { readFileSync } from 'node:fs';
import type { TaskId } from '../domain/identifiers.ts';
import { AnyWordSearch, ContactEmailField, EveryWordSearch, LocationFilter, StatsEndpoint, TrimmedTitle } from './behaviours.ts';
import type { ReferenceBehaviour } from './reference-behaviour.ts';
import { CONTRACT_SCHEMA_FILE } from './reference-server.ts';

/** For one task: behaviours modelling the unmodified workspace and the reference solution. */
export interface ReferencePair {
  readonly baseline: readonly ReferenceBehaviour[];
  readonly solution: readonly ReferenceBehaviour[];
}

/** Raised when a task has no reference solution registered. */
export class MissingReferenceError extends Error {
  constructor(task: string, known: readonly string[]) {
    super(`no reference solution for task "${task}"; known: ${known.join(', ')}`);
    this.name = 'MissingReferenceError';
  }
}

const contractKinds = (): string[] => {
  const schema = JSON.parse(readFileSync(CONTRACT_SCHEMA_FILE, 'utf8')) as { properties: { kind: { enum: string[] } } };
  return schema.properties.kind.enum;
};

/** Reference solutions by task id; a new task registers its pair here. */
export class ReferenceSolutions {
  readonly #pairs = new Map<string, ReferencePair>();

  register(task: string, pair: ReferencePair): this {
    this.#pairs.set(task, pair);
    return this;
  }

  get(task: TaskId | string): ReferencePair {
    const key = typeof task === 'string' ? task : task.value;
    const pair = this.#pairs.get(key);
    if (!pair) throw new MissingReferenceError(key, this.tasks);
    return pair;
  }

  get tasks(): string[] {
    return [...this.#pairs.keys()].sort();
  }

  /** The five tasks of this task set. */
  static standard(): ReferenceSolutions {
    return new ReferenceSolutions()
      .register('add-field', { baseline: [], solution: [new ContactEmailField()] })
      .register('add-filter', { baseline: [], solution: [new LocationFilter()] })
      .register('fix-bug', { baseline: [new AnyWordSearch()], solution: [new EveryWordSearch()] })
      .register('add-endpoint', { baseline: [], solution: [new StatsEndpoint(contractKinds())] })
      .register('tighten-validation', { baseline: [], solution: [new TrimmedTitle()] });
  }
}

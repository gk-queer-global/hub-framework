import { type StackId, TaskId } from '../domain/identifiers.ts';
import type { TaskDefinition } from './task-definition.ts';

/** Raised when a task id is not in the catalog. */
export class UnknownTaskError extends Error {
  constructor(id: string, known: readonly string[]) {
    super(`unknown task "${id}"; known tasks: ${known.join(', ')}`);
    this.name = 'UnknownTaskError';
  }
}

/** The task set, keyed by id. */
export class TaskCatalog {
  readonly #tasks = new Map<string, TaskDefinition>();

  constructor(tasks: readonly TaskDefinition[]) {
    for (const task of tasks) {
      if (this.#tasks.has(task.id.value)) throw new Error(`task ${task.id} is defined twice`);
      this.#tasks.set(task.id.value, task);
    }
  }

  get(id: TaskId | string): TaskDefinition {
    const key = typeof id === 'string' ? TaskId.of(id).value : id.value;
    const task = this.#tasks.get(key);
    if (!task) throw new UnknownTaskError(key, this.ids);
    return task;
  }

  get ids(): string[] {
    return [...this.#tasks.keys()].sort();
  }

  all(): TaskDefinition[] {
    return this.ids.map((id) => this.#tasks.get(id)!);
  }

  /** Throws unless every task has a hint for every given stack (tasks are specified identically for all stacks). */
  assertCovers(stacks: readonly StackId[]): void {
    const missing = this.all().flatMap((task) => stacks.filter((stack) => !task.supports(stack)).map((stack) => `${task.id} on ${stack}`));
    if (missing.length > 0) throw new Error(`tasks without a hint for a stack: ${missing.join(', ')}`);
  }
}

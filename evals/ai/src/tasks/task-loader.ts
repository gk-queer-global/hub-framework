import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { TaskId } from '../domain/identifiers.ts';
import { TaskCatalog } from './task-catalog.ts';
import { type BaselineExpectation, TaskDefinition } from './task-definition.ts';

/** Raised when a task file does not have the expected shape. */
export class TaskFormatError extends Error {
  constructor(file: string, detail: string) {
    super(`${file}: ${detail}`);
    this.name = 'TaskFormatError';
  }
}

/** The name every task folder's definition file has. */
export const TASK_FILE = 'task.yaml';

type Raw = Record<string, unknown>;

/**
 * Reads task definitions: one folder per task under a tasks directory, each
 * with `task.yaml`, its hidden cases folder and any seeded-bug patches.
 */
export class TaskLoader {
  async loadCatalog(tasksDir: string): Promise<TaskCatalog> {
    const entries = (await readdir(tasksDir)).sort();
    const tasks: TaskDefinition[] = [];
    for (const entry of entries) {
      const folder = join(tasksDir, entry);
      if ((await stat(folder)).isDirectory() && existsSync(join(folder, TASK_FILE))) tasks.push(await this.loadTask(folder));
    }
    return new TaskCatalog(tasks);
  }

  async loadTask(folder: string): Promise<TaskDefinition> {
    const file = join(folder, TASK_FILE);
    return this.parse(await readFile(file, 'utf8'), resolve(folder), file);
  }

  /** Parses one task file; relative paths in it are resolved against `folder`. */
  parse(text: string, folder: string, file = TASK_FILE): TaskDefinition {
    const root = record(parse(text), file, 'task');
    const id = TaskId.of(string(root['id'], file, 'id'));
    const hints = stringMap(root['hints'], file, 'hints');
    if (hints.size === 0) throw new TaskFormatError(file, 'hints must name at least one stack');
    const seededBugs = new Map<string, string>();
    if (root['seededBug'] !== undefined) {
      for (const [stack, patch] of stringMap(root['seededBug'], file, 'seededBug')) {
        if (!hints.has(stack)) throw new TaskFormatError(file, `seededBug.${stack} names a stack without a hint`);
        seededBugs.set(stack, resolve(folder, patch));
      }
    }
    return new TaskDefinition({
      id,
      title: string(root['title'], file, 'title'),
      prompt: string(root['prompt'], file, 'prompt'),
      hints,
      seededBugs,
      hiddenCasesDir: resolve(folder, root['hiddenCases'] === undefined ? 'cases' : string(root['hiddenCases'], file, 'hiddenCases')),
      baseline: this.#baseline(root['baseline'], file),
      notes: root['notes'] === undefined ? '' : string(root['notes'], file, 'notes'),
    });
  }

  #baseline(value: unknown, file: string): Map<string, BaselineExpectation> {
    const result = new Map<string, BaselineExpectation>();
    if (value === undefined) return result;
    const root = record(value, file, 'baseline');
    const failures = root['originalFailures'] === undefined ? {} : record(root['originalFailures'], file, 'baseline.originalFailures');
    const ownTests = root['ownTestsPass'] === undefined ? {} : record(root['ownTestsPass'], file, 'baseline.ownTestsPass');
    for (const stack of new Set([...Object.keys(failures), ...Object.keys(ownTests)])) {
      const list = failures[stack] ?? [];
      if (!Array.isArray(list) || !list.every((item) => typeof item === 'string')) {
        throw new TaskFormatError(file, `baseline.originalFailures.${stack} must be a list of case file names`);
      }
      const pass = ownTests[stack] ?? true;
      if (typeof pass !== 'boolean') throw new TaskFormatError(file, `baseline.ownTestsPass.${stack} must be true or false`);
      result.set(stack, { originalFailures: Object.freeze([...list]), ownTestsPass: pass });
    }
    return result;
  }
}

const record = (value: unknown, file: string, where: string): Raw => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TaskFormatError(file, `${where} must be a mapping`);
  return value as Raw;
};

const string = (value: unknown, file: string, where: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new TaskFormatError(file, `${where} must be a non-empty string`);
  return value;
};

const stringMap = (value: unknown, file: string, where: string): Map<string, string> =>
  new Map(Object.entries(record(value, file, where)).map(([key, item]) => [key, string(item, file, `${where}.${key}`)]));

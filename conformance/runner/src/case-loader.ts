import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { AuthMode, ConformanceCase, HttpMethod, Step } from './model.ts';

const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const AUTH_MODES: ReadonlySet<string> = new Set(['none', 'admin', 'wrong']);

/** Raised when a case file does not have the expected shape. */
export class CaseFormatError extends Error {
  constructor(file: string, detail: string) {
    super(`${file}: ${detail}`);
    this.name = 'CaseFormatError';
  }
}

const asRecord = (value: unknown, file: string, where: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new CaseFormatError(file, `${where} must be a mapping`);
  }
  return value as Record<string, unknown>;
};

const asString = (value: unknown, file: string, where: string): string => {
  if (typeof value !== 'string' || value === '') throw new CaseFormatError(file, `${where} must be a non-empty string`);
  return value;
};

/** Reads case files (`*.yaml`) from a folder, sorted by file name, and checks their shape. */
export class CaseLoader {
  async loadDirectory(directory: string): Promise<ConformanceCase[]> {
    const names = (await readdir(directory)).filter((name) => /\.ya?ml$/.test(name)).sort();
    return Promise.all(names.map(async (name) => this.parse(await readFile(join(directory, name), 'utf8'), name)));
  }

  parse(text: string, file: string): ConformanceCase {
    const root = asRecord(parse(text), file, 'case');
    const name = asString(root.name, file, 'name');
    if (!Array.isArray(root.steps) || root.steps.length === 0) throw new CaseFormatError(file, 'steps must be a non-empty list');
    const steps = root.steps.map((raw, index) => this.#parseStep(raw, file, `steps[${index}]`));
    return { name, file, steps };
  }

  #parseStep(raw: unknown, file: string, where: string): Step {
    const step = asRecord(raw, file, where);
    const request = asRecord(step.request, file, `${where}.request`);
    const expect = asRecord(step.expect, file, `${where}.expect`);
    const method = asString(request.method, file, `${where}.request.method`).toUpperCase();
    if (!METHODS.has(method)) throw new CaseFormatError(file, `${where}.request.method "${method}" is not supported`);
    const auth = request.auth === undefined ? 'none' : asString(request.auth, file, `${where}.request.auth`);
    if (!AUTH_MODES.has(auth)) throw new CaseFormatError(file, `${where}.request.auth must be admin or wrong`);
    if (typeof expect.status !== 'number') throw new CaseFormatError(file, `${where}.expect.status must be a number`);
    if (request.json !== undefined && request.body !== undefined) {
      throw new CaseFormatError(file, `${where}.request has both json and body`);
    }
    const save = step.save === undefined ? undefined : asRecord(step.save, file, `${where}.save`);
    return {
      name: asString(step.name, file, `${where}.name`),
      request: {
        method: method as HttpMethod,
        path: asString(request.path, file, `${where}.request.path`),
        headers: request.headers === undefined ? undefined : (asRecord(request.headers, file, `${where}.request.headers`) as Record<string, string>),
        json: request.json,
        body: request.body === undefined ? undefined : asString(request.body, file, `${where}.request.body`),
        auth: auth as AuthMode,
      },
      expect: { status: expect.status, json: expect.json },
      save: save as Record<string, string> | undefined,
    };
  }
}

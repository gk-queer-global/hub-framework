import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { EvaluationResult } from '../domain/results.ts';

/** Writes results.json (pretty-printed, stable key order as produced). */
export class JsonResultWriter {
  async write(result: EvaluationResult, file: string): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(result, null, 2)}\n`);
  }
}

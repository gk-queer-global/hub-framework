import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GradeResult } from '../domain/grade-result.ts';

/** A file in a results folder that is not a grade result. */
export interface SkippedFile {
  readonly file: string;
  readonly reason: string;
}

/** Reads and writes grade results as JSON files. */
export class ResultStore {
  async write(result: GradeResult, file: string): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }

  async read(file: string): Promise<GradeResult> {
    return GradeResult.fromJSON(JSON.parse(await readFile(file, 'utf8')));
  }

  /** Every `*.json` grade result under `dir` (recursively); other JSON files are reported as skipped. */
  async readAll(dir: string): Promise<{ results: GradeResult[]; skipped: SkippedFile[] }> {
    const results: GradeResult[] = [];
    const skipped: SkippedFile[] = [];
    for (const file of await listJson(dir)) {
      try {
        results.push(await this.read(file));
      } catch (error) {
        skipped.push({ file, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    return { results, skipped };
  }
}

const listJson = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listJson(path)));
    else if (entry.name.endsWith('.json')) files.push(path);
  }
  return files;
};

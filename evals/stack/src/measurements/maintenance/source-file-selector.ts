import { glob, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { CodeCategory, SourceRoot } from '../../domain/stack.ts';

/** Most specific first: a file that is a test is not also counted as source. */
const PRECEDENCE: readonly CodeCategory[] = ['tests', 'config', 'source'];

const ALWAYS_EXCLUDED = ['**/node_modules/**', '**/.git/**'];

/** Resolves a stack's source globs into one file list per category, each file in one category only. */
export class SourceFileSelector {
  async select(roots: readonly SourceRoot[]): Promise<Record<CodeCategory, string[]>> {
    const result: Record<CodeCategory, string[]> = { source: [], tests: [], config: [] };
    for (const part of await this.selectByRoot(roots)) for (const category of PRECEDENCE) result[category].push(...part.files[category]);
    for (const category of PRECEDENCE) result[category].sort();
    return result;
  }

  /** The same selection, kept per root (a file claimed by an earlier root is not repeated). */
  async selectByRoot(roots: readonly SourceRoot[]): Promise<{ root: SourceRoot; files: Record<CodeCategory, string[]> }[]> {
    const parts: { root: SourceRoot; files: Record<CodeCategory, string[]> }[] = [];
    const taken = new Set<string>();
    for (const root of roots) {
      const result: Record<CodeCategory, string[]> = { source: [], tests: [], config: [] };
      for (const category of PRECEDENCE) {
        const patterns = root.categories[category];
        if (patterns.length === 0) continue;
        for await (const entry of glob([...patterns], { cwd: root.root, exclude: [...ALWAYS_EXCLUDED, ...root.exclude] })) {
          const full = join(root.root, entry);
          if (taken.has(full) || !(await stat(full)).isFile()) continue;
          taken.add(full);
          result[category].push(full);
        }
      }
      for (const category of PRECEDENCE) result[category].sort();
      parts.push({ root, files: result });
    }
    return parts;
  }
}

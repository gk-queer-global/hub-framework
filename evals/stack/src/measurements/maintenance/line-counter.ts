import { readFile } from 'node:fs/promises';
import { extname, basename } from 'node:path';
import type { CommandRunner } from '../../ports/command-runner.ts';

export interface FileLines {
  readonly file: string;
  readonly language: string;
  readonly code: number;
  readonly comment: number;
  readonly blank: number;
}

/** Counts code, comment and blank lines per file. */
export interface LineCounter {
  readonly name: string;
  count(files: readonly string[]): Promise<FileLines[]>;
}

interface LanguageRule { readonly name: string; readonly line: readonly string[]; readonly block?: readonly [string, string] }

const C_LIKE = { line: ['//'], block: ['/*', '*/'] as const };
const LANGUAGES: Readonly<Record<string, LanguageRule>> = {
  '.go': { name: 'Go', ...C_LIKE },
  '.ts': { name: 'TypeScript', ...C_LIKE },
  '.tsx': { name: 'TypeScript', ...C_LIKE },
  '.mts': { name: 'TypeScript', ...C_LIKE },
  '.js': { name: 'JavaScript', ...C_LIKE },
  '.jsx': { name: 'JavaScript', ...C_LIKE },
  '.mjs': { name: 'JavaScript', ...C_LIKE },
  '.cjs': { name: 'JavaScript', ...C_LIKE },
  '.css': { name: 'CSS', line: [], block: ['/*', '*/'] },
  '.scss': { name: 'Sass', ...C_LIKE },
  '.sql': { name: 'SQL', line: ['--'], block: ['/*', '*/'] },
  '.yaml': { name: 'YAML', line: ['#'] },
  '.yml': { name: 'YAML', line: ['#'] },
  '.toml': { name: 'TOML', line: ['#'] },
  '.json': { name: 'JSON', line: [] },
  '.jsonc': { name: 'JSON', ...C_LIKE },
  '.html': { name: 'HTML', line: [], block: ['<!--', '-->'] },
  '.sh': { name: 'Shell', line: ['#'] },
  '.md': { name: 'Markdown', line: [] },
};
const BY_NAME: Readonly<Record<string, LanguageRule>> = {
  Dockerfile: { name: 'Dockerfile', line: ['#'] },
  'go.mod': { name: 'Go module', line: ['//'] },
  Makefile: { name: 'Makefile', line: ['#'] },
};

/**
 * Built-in counter, used when scc is not available. A line is blank when it
 * holds only whitespace, a comment when it holds only a comment (line or
 * block), code otherwise. It does not parse strings, so a comment marker
 * inside a string literal on its own line is miscounted; scc handles that.
 */
export class BuiltinLineCounter implements LineCounter {
  readonly name = 'built-in line counter';

  static languageOf(file: string): LanguageRule {
    return BY_NAME[basename(file)] ?? LANGUAGES[extname(file).toLowerCase()] ?? { name: extname(file).slice(1).toUpperCase() || 'Other', line: [] };
  }

  async count(files: readonly string[]): Promise<FileLines[]> {
    return Promise.all(files.map(async (file) => ({ file, ...BuiltinLineCounter.countText(await readFile(file, 'utf8'), BuiltinLineCounter.languageOf(file)) })));
  }

  static countText(text: string, rule: LanguageRule): Omit<FileLines, 'file'> {
    let code = 0;
    let comment = 0;
    let blank = 0;
    let inBlock = false;
    const lines = text.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    for (const raw of lines) {
      const line = raw.trim();
      if (inBlock) {
        comment += 1;
        if (rule.block && line.includes(rule.block[1])) inBlock = false;
        continue;
      }
      if (line === '') blank += 1;
      else if (rule.line.some((marker) => line.startsWith(marker))) comment += 1;
      else if (rule.block && line.startsWith(rule.block[0])) {
        comment += 1;
        inBlock = !line.slice(rule.block[0].length).includes(rule.block[1]);
      } else code += 1;
    }
    return { language: rule.name, code, comment, blank };
  }
}

interface SccLanguage { Name: string; Files?: { Location: string; Language: string; Code: number; Comment: number; Blank: number }[] }

/** Ben Boyter's scc, run per batch of files with --by-file JSON output. */
export class SccLineCounter implements LineCounter {
  readonly name: string;
  readonly #commands: CommandRunner;
  readonly #binary: string;

  constructor(commands: CommandRunner, binary: string, version: string) {
    this.#commands = commands;
    this.#binary = binary;
    this.name = `scc ${version}`;
  }

  /** scc when it runs, else the built-in counter. SCC_BIN overrides the binary. */
  static async detect(commands: CommandRunner, binary = process.env.SCC_BIN ?? 'scc'): Promise<LineCounter> {
    const probe = await commands.run({ name: 'scc --version', cwd: '.', run: `${binary} --version`, env: {}, timeoutMs: 30_000 });
    if (probe.exitCode !== 0) return new BuiltinLineCounter();
    return new SccLineCounter(commands, binary, probe.stdout.trim().replace(/^scc version /, ''));
  }

  async count(files: readonly string[]): Promise<FileLines[]> {
    const result: FileLines[] = [];
    const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
    for (let i = 0; i < files.length; i += 400) {
      const batch = files.slice(i, i + 400);
      const run = await this.#commands.run({ name: 'scc', cwd: '.', run: `${this.#binary} --by-file --format json --no-cocomo ${batch.map(quote).join(' ')}`, env: {}, timeoutMs: 120_000 });
      if (run.exitCode !== 0) throw new Error(`scc failed: ${run.stderr.slice(0, 300)}`);
      result.push(...SccLineCounter.parse(run.stdout));
    }
    return result;
  }

  static parse(stdout: string): FileLines[] {
    const languages = JSON.parse(stdout) as SccLanguage[];
    return languages.flatMap((language) => (language.Files ?? []).map((f) => ({ file: f.Location, language: f.Language, code: f.Code, comment: f.Comment, blank: f.Blank })));
  }
}

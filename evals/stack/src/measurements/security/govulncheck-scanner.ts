import type { SecurityTarget } from '../../domain/stack.ts';
import { emptyCounts, type Finding, notRun, type ScanContext, type ScanResult, type SecurityScanner } from './scanner.ts';

interface GovulnMessage {
  osv?: { id: string; summary?: string; aliases?: string[] };
  finding?: { osv: string; trace: { module?: string; package?: string; function?: string; position?: { filename?: string; line?: number } }[] };
}

/**
 * govulncheck (Go vulnerability database). It reports a vulnerability as
 * "called" only when the code reaches the vulnerable function; those are
 * counted as high, module-level matches the code does not call as low.
 * GOVULNCHECK_BIN overrides the binary.
 */
export class GovulncheckScanner implements SecurityScanner {
  readonly name = 'govulncheck';
  readonly #binary: string;

  constructor(binary = process.env.GOVULNCHECK_BIN ?? 'govulncheck') {
    this.#binary = binary;
  }

  async scan(target: SecurityTarget, context: ScanContext): Promise<ScanResult> {
    const [path] = target.paths;
    if (!path) return notRun(this.name, 'no path given');
    const version = await context.commands.run({ name: 'govulncheck -version', cwd: path, run: `${this.#binary} -version`, env: {}, timeoutMs: 60_000 });
    if (version.exitCode !== 0) return notRun(this.name, `govulncheck is not installed (${(version.stderr || version.stdout).trim().slice(0, 200)})`);
    const result = await context.commands.run({ name: 'govulncheck', cwd: path, run: `${this.#binary} -format json ./...`, env: {}, timeoutMs: 900_000 });
    if (result.exitCode !== 0 && !result.stdout.includes('"config"')) return notRun(this.name, `govulncheck failed (exit ${result.exitCode}): ${result.stderr.slice(-400)}`);
    const parsed = GovulncheckScanner.parse(result.stdout);
    return { ...parsed, notes: [version.stdout.split('\n').find((l) => l.includes('Scanner')) ?? '', ...parsed.notes].filter(Boolean) };
  }

  /** Parses the JSON message stream (concatenated JSON objects). */
  static parse(stdout: string): ScanResult {
    const messages = GovulncheckScanner.#split(stdout);
    const summaries = new Map<string, string>();
    const called = new Map<string, Finding>();
    const moduleOnly = new Set<string>();
    for (const message of messages) {
      if (message.osv) summaries.set(message.osv.id, message.osv.summary ?? '');
      const finding = message.finding;
      if (!finding) continue;
      const frame = finding.trace[0];
      if (frame?.function) {
        const caller = finding.trace.find((f) => f.position?.filename && !f.module?.startsWith('golang.org/toolchain')) ?? finding.trace[finding.trace.length - 1];
        const location = caller?.position?.filename ? `${caller.position.filename}:${caller.position.line ?? 0}` : `${frame.module ?? ''} ${frame.package ?? ''}.${frame.function}`;
        if (!called.has(finding.osv)) called.set(finding.osv, { severity: 'high', id: finding.osv, title: '', location });
      } else {
        moduleOnly.add(finding.osv);
      }
    }
    for (const id of called.keys()) moduleOnly.delete(id);
    const counts = emptyCounts();
    counts.high = called.size;
    counts.low = moduleOnly.size;
    const serious = [...called.values()].map((f) => ({ ...f, title: summaries.get(f.id) ?? '' }));
    return { tool: 'govulncheck', status: 'ran', counts, serious, notes: ['high = vulnerable function is called; low = in a required module or imported package but not called'] };
  }

  static #split(stream: string): GovulnMessage[] {
    const messages: GovulnMessage[] = [];
    let depth = 0;
    let start = -1;
    let inString = false;
    for (let i = 0; i < stream.length; i += 1) {
      const c = stream[i];
      if (inString) {
        if (c === '\\') i += 1;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === '{') { if (depth === 0) start = i; depth += 1; }
      else if (c === '}') { depth -= 1; if (depth === 0 && start >= 0) messages.push(JSON.parse(stream.slice(start, i + 1)) as GovulnMessage); }
    }
    return messages;
  }
}

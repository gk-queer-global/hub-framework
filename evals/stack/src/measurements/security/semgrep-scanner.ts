import type { SecurityTarget } from '../../domain/stack.ts';
import { emptyCounts, type Finding, notRun, type ScanContext, type ScanResult, type SecurityScanner, type Severity } from './scanner.ts';

interface SemgrepJson {
  results: { check_id: string; path: string; start: { line: number }; extra: { severity: string; message: string; metadata?: { impact?: string } } }[];
  errors: { level?: string; message?: string; type?: unknown }[];
  version?: string;
  paths?: { scanned?: string[] };
}

const SEVERITY_MAP: Readonly<Record<string, Severity>> = { ERROR: 'high', WARNING: 'medium', INFO: 'low', CRITICAL: 'critical', HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };

/** Semgrep Community Edition with the configured rule sources (SEMGREP_BIN overrides the binary). */
export class SemgrepScanner implements SecurityScanner {
  readonly name = 'semgrep';
  readonly #binary: string;

  constructor(binary = process.env.SEMGREP_BIN ?? 'semgrep') {
    this.#binary = binary;
  }

  async scan(target: SecurityTarget, context: ScanContext): Promise<ScanResult> {
    if (context.semgrepConfigs.length === 0) return notRun(this.name, 'no semgrep rule sources configured (--semgrep-config)');
    // Without these, semgrep checks semgrep.dev for a newer version and waits on the network after printing its version.
    const quiet = { SEMGREP_ENABLE_VERSION_CHECK: '0', SEMGREP_SEND_METRICS: 'off' };
    const version = await context.commands.run({ name: 'semgrep --version', cwd: '.', run: `${this.#binary} --version --disable-version-check`, env: quiet, timeoutMs: 60_000 });
    if (version.exitCode !== 0) return notRun(this.name, `semgrep --version failed (exit ${version.exitCode}): ${(version.stderr || version.stdout).trim().slice(0, 300)}`);
    const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
    const configs = context.semgrepConfigs.map((c) => `--config ${quote(c)}`).join(' ');
    const run = `${this.#binary} scan ${configs} --json --metrics=off --disable-version-check --quiet ${target.paths.map(quote).join(' ')}`;
    const result = await context.commands.run({ name: 'semgrep scan', cwd: '.', run, env: quiet, timeoutMs: 900_000 });
    try {
      const parsed = SemgrepScanner.parse(result.stdout);
      return { ...parsed, notes: [`semgrep ${version.stdout.trim()}; rules: ${context.semgrepConfigs.join(', ')}`, ...parsed.notes] };
    } catch (error) {
      return notRun(this.name, `semgrep gave no JSON report (exit ${result.exitCode}): ${(error as Error).message} ${result.stderr.slice(-300)}`);
    }
  }

  static parse(stdout: string): ScanResult {
    const json = JSON.parse(stdout) as SemgrepJson;
    const counts = emptyCounts();
    const serious: Finding[] = [];
    for (const r of json.results) {
      const severity = SEVERITY_MAP[r.extra.severity.toUpperCase()] ?? 'info';
      counts[severity] += 1;
      if (severity === 'critical' || severity === 'high') {
        serious.push({ severity, id: r.check_id, title: r.extra.message.split('\n')[0]!.slice(0, 200), location: `${r.path}:${r.start.line}` });
      }
    }
    const errorCount = json.errors.filter((e) => e.level !== 'warn').length;
    const notes = [`${json.paths?.scanned?.length ?? '?'} files scanned; severity mapping ERROR=high, WARNING=medium, INFO=low`];
    if (errorCount > 0) notes.push(`${errorCount} semgrep errors (rules or files it could not parse)`);
    return { tool: 'semgrep', status: 'ran', counts, serious, notes };
  }
}

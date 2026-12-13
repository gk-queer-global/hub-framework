import type { SecurityTarget } from '../../domain/stack.ts';
import { emptyCounts, type Finding, notRun, type ScanContext, type ScanResult, type SecurityScanner, type Severity } from './scanner.ts';

interface AuditJson {
  metadata?: { vulnerabilities?: Record<string, number>; dependencies?: { total?: number } };
  vulnerabilities?: Record<string, { severity: string; via: (string | { title?: string; url?: string; source?: number })[]; nodes?: string[]; isDirect?: boolean }>;
  error?: { summary?: string };
}

/** `npm audit --json` against the lockfile (npm's advisory database). */
export class NpmAuditScanner implements SecurityScanner {
  readonly name = 'npm-audit';

  async scan(target: SecurityTarget, context: ScanContext): Promise<ScanResult> {
    const [path] = target.paths;
    if (!path) return notRun(this.name, 'no path given');
    const result = await context.commands.run({ name: `npm audit ${path}`, cwd: path, run: 'npm audit --json', env: {}, timeoutMs: 300_000 });
    try {
      return NpmAuditScanner.parse(result.stdout);
    } catch (error) {
      return notRun(this.name, `npm audit gave no JSON report (exit ${result.exitCode}): ${(error as Error).message} ${result.stderr.slice(0, 300)}`);
    }
  }

  static parse(stdout: string): ScanResult {
    const json = JSON.parse(stdout) as AuditJson;
    if (json.error) throw new Error(json.error.summary ?? 'npm audit error');
    const counts = emptyCounts();
    const meta = json.metadata?.vulnerabilities ?? {};
    counts.critical = meta.critical ?? 0;
    counts.high = meta.high ?? 0;
    counts.medium = meta.moderate ?? 0;
    counts.low = meta.low ?? 0;
    counts.info = meta.info ?? 0;
    const serious: Finding[] = [];
    for (const [name, vulnerability] of Object.entries(json.vulnerabilities ?? {})) {
      const severity = (vulnerability.severity === 'moderate' ? 'medium' : vulnerability.severity) as Severity;
      if (severity !== 'critical' && severity !== 'high') continue;
      const advisories = vulnerability.via.filter((v): v is { title?: string; url?: string } => typeof v === 'object');
      const via = vulnerability.via.filter((v): v is string => typeof v === 'string');
      serious.push({
        severity,
        id: advisories.map((a) => a.url ?? '').filter(Boolean).join(' ') || `via ${via.join(', ')}`,
        title: advisories.map((a) => a.title).filter(Boolean).join('; ') || `depends on vulnerable ${via.join(', ')}`,
        location: `${name}${vulnerability.isDirect ? ' (direct)' : ''} at ${(vulnerability.nodes ?? []).slice(0, 2).join(', ')}`,
      });
    }
    return { tool: 'npm audit', status: 'ran', counts, serious, notes: [`${json.metadata?.dependencies?.total ?? '?'} packages audited`] };
  }
}

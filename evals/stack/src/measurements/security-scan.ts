import { Metrics } from '../domain/metric-factory.ts';
import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';
import { GovulncheckScanner } from './security/govulncheck-scanner.ts';
import { NpmAuditScanner } from './security/npm-audit-scanner.ts';
import { type ScanResult, ScannerRegistry, SEVERITIES } from './security/scanner.ts';
import { SemgrepScanner } from './security/semgrep-scanner.ts';

export const defaultScanners = (): ScannerRegistry =>
  new ScannerRegistry().register(new NpmAuditScanner()).register(new SemgrepScanner()).register(new GovulncheckScanner());

/** Dependency advisories and static analysis, counted by severity per target. */
export class SecurityScanMeasurement implements Measurement {
  readonly id = 'security';
  readonly title = 'Security scans';
  readonly phase = 'static' as const;
  readonly method = 'npm audit (npm advisory database) on each package lockfile; Semgrep Community Edition static analysis on the code written for the prototype; govulncheck (Go vulnerability database, call-graph aware) on the Go module. Counts are by normalised severity; every high or critical finding is listed with its location.';
  readonly sources = [
    { title: 'npm audit', url: 'https://docs.npmjs.com/cli/commands/npm-audit' },
    { title: 'Semgrep CE', url: 'https://semgrep.dev/docs/getting-started/quickstart-oss' },
    { title: 'semgrep-rules (open rule set)', url: 'https://github.com/semgrep/semgrep-rules' },
    { title: 'govulncheck', url: 'https://go.dev/doc/tutorial/govulncheck' },
  ];
  readonly notes: readonly string[] = [];
  readonly #scanners: ScannerRegistry;

  constructor(scanners: ScannerRegistry = defaultScanners()) {
    this.#scanners = scanners;
  }

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const metrics = [];
    const notes: string[] = [];
    const detail: Record<string, ScanResult> = {};
    for (const target of stack.security) {
      context.log(`  ${stack.id} ${target.label}`);
      const result = await this.#scanners.get(target.scanner).scan(target, { commands: context.commands, semgrepConfigs: context.settings.semgrepConfigs });
      detail[target.label] = result;
      if (result.status === 'not-run') {
        metrics.push(Metrics.value(`${target.label}.status`, `${target.label}`, '', `not run: ${result.reason}`));
        continue;
      }
      const counts = SEVERITIES.filter((s) => s !== 'info').map((s) => `${s} ${result.counts[s]}`).join(', ');
      metrics.push(Metrics.value(`${target.label}.counts`, `${target.label}`, 'findings', counts));
      metrics.push(Metrics.value(`${target.label}.serious`, `${target.label}: high + critical`, 'findings', result.counts.critical + result.counts.high));
      notes.push(...result.notes.map((n) => `${target.label}: ${n}`));
      notes.push(...result.serious.map((f) => `${target.label} ${f.severity.toUpperCase()}: ${f.id}, ${f.title} (${f.location})`));
    }
    return StackOutcomes.ok(metrics, [...notes, ...stack.annotations(this.id)], detail);
  }
}

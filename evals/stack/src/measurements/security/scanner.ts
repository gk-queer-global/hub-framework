import type { SecurityTarget } from '../../domain/stack.ts';
import type { CommandRunner } from '../../ports/command-runner.ts';

/** Normalised severities, most severe first. */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  readonly severity: Severity;
  readonly id: string;
  readonly title: string;
  /** file:line for code findings, package name (and path) for dependency findings. */
  readonly location: string;
}

export interface ScanResult {
  readonly tool: string;
  readonly status: 'ran' | 'not-run';
  readonly reason?: string;
  readonly counts: Readonly<Record<Severity, number>>;
  /** Findings at high or critical severity. */
  readonly serious: readonly Finding[];
  readonly notes: readonly string[];
}

export interface ScanContext {
  readonly commands: CommandRunner;
  readonly semgrepConfigs: readonly string[];
}

/** One scanning tool; the registry picks it by the target's `scanner` name. */
export interface SecurityScanner {
  readonly name: string;
  scan(target: SecurityTarget, context: ScanContext): Promise<ScanResult>;
}

export const emptyCounts = (): Record<Severity, number> => ({ critical: 0, high: 0, medium: 0, low: 0, info: 0 });

export const notRun = (tool: string, reason: string): ScanResult => ({ tool, status: 'not-run', reason, counts: emptyCounts(), serious: [], notes: [] });

/** Scanners by name. */
export class ScannerRegistry {
  readonly #scanners = new Map<string, SecurityScanner>();

  register(scanner: SecurityScanner): this {
    this.#scanners.set(scanner.name, scanner);
    return this;
  }

  get(name: string): SecurityScanner {
    const scanner = this.#scanners.get(name);
    if (!scanner) throw new Error(`unknown scanner ${name}; known: ${[...this.#scanners.keys()].join(', ')}`);
    return scanner;
  }
}

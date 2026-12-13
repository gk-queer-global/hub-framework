import type { ProcessSnapshot } from '../ports/process-sampler.ts';
import type { ProcessRole } from '../domain/stack.ts';
import { Sample } from '../domain/sample.ts';

export type Window = 'idle' | 'load';

/** RSS and CPU samples of a process tree, grouped by role, split into idle and load windows. */
export class MemoryProfile {
  readonly #roles: readonly ProcessRole[];
  readonly #samples: { window: Window; at: number; byRole: Map<string, number>; cpuByRole: Map<string, number> }[] = [];

  constructor(roles: readonly ProcessRole[]) {
    this.#roles = roles;
  }

  /** Adds one snapshot of the tree; processes matching no role are counted under "other". */
  add(window: Window, at: number, tree: readonly ProcessSnapshot[]): void {
    const byRole = new Map<string, number>();
    const cpuByRole = new Map<string, number>();
    for (const p of tree) {
      const role = this.#roles.find((r) => r.comm === p.comm)?.label ?? 'other';
      byRole.set(role, (byRole.get(role) ?? 0) + p.rssBytes);
      cpuByRole.set(role, (cpuByRole.get(role) ?? 0) + p.cpuSeconds);
    }
    this.#samples.push({ window, at, byRole, cpuByRole });
  }

  roles(): string[] {
    const seen = new Set<string>();
    for (const s of this.#samples) for (const role of s.byRole.keys()) seen.add(role);
    return [...this.#roles.map((r) => r.label).filter((l) => seen.has(l)), ...[...seen].filter((l) => !this.#roles.some((r) => r.label === l))];
  }

  #series(role: string | 'total', window: Window): number[] {
    return this.#samples.filter((s) => s.window === window).map((s) => (role === 'total' ? [...s.byRole.values()].reduce((a, b) => a + b, 0) : s.byRole.get(role) ?? 0));
  }

  idle(role: string | 'total'): number | null {
    const series = this.#series(role, 'idle');
    return series.length ? new Sample(series).median : null;
  }

  peak(role: string | 'total'): number | null {
    const series = [...this.#series(role, 'idle'), ...this.#series(role, 'load')];
    return series.length ? Math.max(...series) : null;
  }

  /** Median over the second half of the load window (after the process has grown to its working size). */
  steady(role: string | 'total'): number | null {
    const series = this.#series(role, 'load');
    if (series.length === 0) return null;
    return new Sample(series.slice(Math.floor(series.length / 2))).median;
  }

  /** Average CPU cores used during the load window (CPU seconds over wall seconds, first to last load sample). */
  cpuCores(role: string | 'total'): number | null {
    const load = this.#samples.filter((s) => s.window === 'load');
    const first = load[0];
    const last = load[load.length - 1];
    if (!first || !last || last.at <= first.at) return null;
    const cpu = (s: (typeof load)[number]) => (role === 'total' ? [...s.cpuByRole.values()].reduce((a, b) => a + b, 0) : s.cpuByRole.get(role) ?? 0);
    return Math.max(0, cpu(last) - cpu(first)) / ((last.at - first.at) / 1000);
  }

  get sampleCount(): number {
    return this.#samples.length;
  }
}

import type { SampleSummary } from './sample.ts';

/** One reported number (or text) for one stack. */
export interface Metric {
  /** Stable key used to line stacks up in one table row. */
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  /** The headline value (the median when `sample` is set). */
  readonly value: number | string | null;
  /** Present when the value comes from repetitions. */
  readonly sample?: SampleSummary;
}

export type OutcomeStatus = 'ok' | 'skipped' | 'failed';

/** What one measurement found for one stack. */
export interface StackOutcome {
  readonly status: OutcomeStatus;
  readonly reason?: string;
  readonly metrics: readonly Metric[];
  readonly notes: readonly string[];
  /** Measurement-specific detail kept in results.json only. */
  readonly detail?: unknown;
}

export const StackOutcomes = {
  ok(metrics: readonly Metric[], notes: readonly string[] = [], detail?: unknown): StackOutcome {
    return { status: 'ok', metrics, notes, detail };
  },
  skipped(reason: string, metrics: readonly Metric[] = [], notes: readonly string[] = []): StackOutcome {
    return { status: 'skipped', reason, metrics, notes };
  },
  failed(error: unknown, metrics: readonly Metric[] = []): StackOutcome {
    const reason = error instanceof Error ? error.message : String(error);
    return { status: 'failed', reason, metrics, notes: [] };
  },
};

export interface Source {
  readonly title: string;
  readonly url: string;
}

/** One measurement across every stack: one table in the report. */
export interface MeasurementReport {
  readonly id: string;
  readonly title: string;
  readonly method: string;
  readonly sources: readonly Source[];
  readonly notes: readonly string[];
  readonly stacks: Readonly<Record<string, StackOutcome>>;
  readonly durationMs: number;
}

export interface StackSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export interface EnvironmentInfo {
  readonly cpuModel: string;
  readonly cpuCount: number;
  readonly memoryGiB: number;
  readonly os: string;
  readonly versions: Readonly<Record<string, string>>;
}

/** The whole evaluation, as written to results.json. */
export interface EvaluationResult {
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly profile: string;
  readonly settings: unknown;
  readonly environment: EnvironmentInfo;
  readonly stacks: readonly StackSummary[];
  readonly measurements: readonly MeasurementReport[];
  readonly caveats: readonly string[];
  /** Measurements re-run after the main run (see ResultMerger). */
  readonly amendments?: readonly string[];
}

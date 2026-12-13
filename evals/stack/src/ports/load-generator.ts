import type { LatencySummary } from '../domain/latency.ts';

export interface LoadRequest {
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** Supplies the request to send for each index (so ids can rotate). */
export interface RequestPlan {
  readonly name: string;
  readonly expectedStatus: number;
  request(index: number): LoadRequest;
}

export interface LoadRunSpec {
  readonly baseUrl: string;
  readonly plan: RequestPlan;
  readonly durationSeconds: number;
  /** Concurrent connections (closed model) or the connection cap (open model). */
  readonly connections: number;
  /** Requests per second for the open (fixed-rate) model. */
  readonly ratePerSecond?: number;
}

export interface LoadRunResult {
  readonly generator: string;
  readonly durationSeconds: number;
  readonly sent: number;
  readonly completed: number;
  /** Completed responses per second over the measured window. */
  readonly throughput: number;
  /** Responses with another status than expected, plus transport errors and timeouts. */
  readonly errors: number;
  readonly statusCounts: Readonly<Record<string, number>>;
  /** Primary latency (for fixed-rate runs: measured from each request's intended send time). */
  readonly latency: LatencySummary;
  /** Latency from the actual send time, when it differs from `latency`. */
  readonly serviceLatency?: LatencySummary;
}

export type LoadModel = 'max-throughput' | 'fixed-rate';

export interface LoadGenerator {
  readonly name: string;
  readonly model: LoadModel;
  run(spec: LoadRunSpec): Promise<LoadRunResult>;
}

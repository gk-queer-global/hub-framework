import { Metrics } from '../domain/metric-factory.ts';
import type { Metric } from '../domain/results.ts';
import type { LoadSettings } from '../orchestration/settings.ts';
import type { LoadGenerator, LoadRunResult, RequestPlan } from '../ports/load-generator.ts';

export interface SeriesResult {
  readonly metrics: Metric[];
  readonly runs: readonly LoadRunResult[];
}

/**
 * One warm-up run (discarded), then `repetitions` measured runs of the same
 * plan; each reported number is the median over the runs, with min and max
 * kept as the spread.
 */
export class LoadSeries {
  readonly #settings: LoadSettings;

  constructor(settings: LoadSettings) {
    this.#settings = settings;
  }

  async run(generator: LoadGenerator, baseUrl: string, plan: RequestPlan, keyPrefix: string, labelPrefix: string, ratePerSecond?: number): Promise<SeriesResult> {
    const s = this.#settings;
    const connections = generator.model === 'fixed-rate' ? s.fixedRateConnections : s.connections;
    const spec = (durationSeconds: number) => ({ baseUrl, plan, connections, durationSeconds, ...(ratePerSecond ? { ratePerSecond } : {}) });
    if (s.warmupSeconds > 0) await generator.run(spec(s.warmupSeconds));
    const runs: LoadRunResult[] = [];
    for (let i = 0; i < s.repetitions; i += 1) runs.push(await generator.run(spec(s.durationSeconds)));
    return { metrics: LoadSeries.metricsFor(runs, keyPrefix, labelPrefix), runs };
  }

  static metricsFor(runs: readonly LoadRunResult[], keyPrefix: string, labelPrefix: string): Metric[] {
    const of = (pick: (run: LoadRunResult) => number) => runs.map(pick);
    return [
      Metrics.sampled(`${keyPrefix}.rps`, `${labelPrefix}: throughput`, 'req/s', of((r) => r.throughput)),
      Metrics.sampled(`${keyPrefix}.p50`, `${labelPrefix}: p50 latency`, 'ms', of((r) => r.latency.p50)),
      Metrics.sampled(`${keyPrefix}.p95`, `${labelPrefix}: p95 latency`, 'ms', of((r) => r.latency.p95)),
      Metrics.sampled(`${keyPrefix}.p99`, `${labelPrefix}: p99 latency`, 'ms', of((r) => r.latency.p99)),
      Metrics.sampled(`${keyPrefix}.max`, `${labelPrefix}: max latency`, 'ms', of((r) => r.latency.max)),
      Metrics.value(`${keyPrefix}.errors`, `${labelPrefix}: errors (all runs)`, 'responses', runs.reduce((sum, r) => sum + r.errors, 0)),
    ];
  }
}

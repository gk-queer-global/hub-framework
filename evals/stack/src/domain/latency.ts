import * as hdr from 'hdr-histogram-js';

/** Latency percentiles of one load run, in milliseconds. */
export interface LatencySummary {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly mean: number;
}

/**
 * Records response times in an HDR histogram (Gil Tene's HdrHistogram, 3
 * significant digits, microsecond resolution) so percentiles keep their
 * precision at any count without storing every value.
 */
export class LatencyRecorder {
  readonly #histogram: hdr.Histogram;

  constructor() {
    this.#histogram = hdr.build({ lowestDiscernibleValue: 1, highestTrackableValue: 120_000_000, numberOfSignificantValueDigits: 3 });
  }

  /** Records one response time in milliseconds (fractions kept to the microsecond). */
  record(milliseconds: number): void {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new RangeError(`latency must be a non-negative number, got ${milliseconds}`);
    this.#histogram.recordValue(Math.max(1, Math.round(milliseconds * 1000)));
  }

  get count(): number {
    return this.#histogram.totalCount;
  }

  summary(): LatencySummary {
    const h = this.#histogram;
    if (h.totalCount === 0) return { count: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 };
    const ms = (micros: number) => micros / 1000;
    return {
      count: h.totalCount,
      p50: ms(h.getValueAtPercentile(50)),
      p95: ms(h.getValueAtPercentile(95)),
      p99: ms(h.getValueAtPercentile(99)),
      max: ms(h.maxValue),
      mean: ms(h.mean),
    };
  }
}

/**
 * A set of repeated observations of one quantity (for example requests/s over
 * three repetitions). Immutable. Quantiles use the nearest-rank definition
 * (Hyndman and Fan definition 1), so every reported value is one that was
 * actually observed; the median uses the usual mean of the two middle values.
 */
export class Sample {
  readonly values: readonly number[];
  readonly #sorted: readonly number[];

  constructor(values: readonly number[]) {
    if (values.some((value) => !Number.isFinite(value))) throw new RangeError('sample values must be finite numbers');
    this.values = [...values];
    this.#sorted = [...values].sort((a, b) => a - b);
  }

  static of(...values: number[]): Sample {
    return new Sample(values);
  }

  get size(): number {
    return this.values.length;
  }

  get isEmpty(): boolean {
    return this.values.length === 0;
  }

  get min(): number {
    return this.#require(this.#sorted[0]);
  }

  get max(): number {
    return this.#require(this.#sorted[this.#sorted.length - 1]);
  }

  get mean(): number {
    this.#require(this.#sorted[0]);
    return this.values.reduce((sum, value) => sum + value, 0) / this.values.length;
  }

  get median(): number {
    const n = this.#sorted.length;
    const middle = Math.floor(n / 2);
    if (n % 2 === 1) return this.#require(this.#sorted[middle]);
    return (this.#require(this.#sorted[middle - 1]) + this.#require(this.#sorted[middle])) / 2;
  }

  /** Spread as max minus min. */
  get range(): number {
    return this.max - this.min;
  }

  /** Spread relative to the median (0.1 = 10 %); 0 when the median is 0. */
  get relativeRange(): number {
    const median = this.median;
    return median === 0 ? 0 : this.range / Math.abs(median);
  }

  /** Nearest-rank quantile, q in [0, 1]. */
  quantile(q: number): number {
    if (q < 0 || q > 1 || Number.isNaN(q)) throw new RangeError(`quantile must be within [0, 1], got ${q}`);
    const n = this.#sorted.length;
    const rank = Math.max(1, Math.ceil(q * n));
    return this.#require(this.#sorted[rank - 1]);
  }

  summary(): SampleSummary {
    return { n: this.size, median: this.median, min: this.min, max: this.max, p90: this.quantile(0.9), values: [...this.values] };
  }

  #require(value: number | undefined): number {
    if (value === undefined) throw new RangeError('sample is empty');
    return value;
  }
}

/** Plain-data view of a Sample for JSON results. */
export interface SampleSummary {
  readonly n: number;
  readonly median: number;
  readonly min: number;
  readonly max: number;
  readonly p90: number;
  readonly values: readonly number[];
}

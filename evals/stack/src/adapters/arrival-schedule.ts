export interface DueRequest {
  readonly index: number;
  /** Intended send time, milliseconds after the run started. */
  readonly offsetMs: number;
}

/** Evenly spaced intended send times for a fixed request rate. */
export class ArrivalSchedule {
  readonly intervalMs: number;
  readonly total: number;
  #next = 0;

  constructor(ratePerSecond: number, durationSeconds: number) {
    if (!(ratePerSecond > 0) || !(durationSeconds > 0)) throw new RangeError('rate and duration must be positive');
    this.intervalMs = 1000 / ratePerSecond;
    this.total = Math.round(ratePerSecond * durationSeconds);
  }

  /** Every not-yet-taken request due at or before `elapsedMs` (catches up after a late tick). */
  dueUntil(elapsedMs: number): DueRequest[] {
    const due: DueRequest[] = [];
    while (this.#next < this.total && this.#next * this.intervalMs <= elapsedMs) {
      due.push({ index: this.#next, offsetMs: this.#next * this.intervalMs });
      this.#next += 1;
    }
    return due;
  }

  get isExhausted(): boolean {
    return this.#next >= this.total;
  }
}

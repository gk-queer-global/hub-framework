/**
 * Small ports for things that differ between production and tests. Passing
 * them in, instead of calling `Date.now()` or `crypto.randomUUID()` inline,
 * keeps the domain free of global state and makes tests deterministic.
 */

/** Tells the current time. */
export interface Clock {
  now(): Date;
}

/** Makes new record ids. */
export interface IdGenerator {
  next(): string;
}

/**
 * Runs work after the response is sent (`ExecutionContext.waitUntil` on
 * Workers). Used by workflow steps whose execution type is `async`.
 */
export interface BackgroundScheduler {
  schedule(work: Promise<unknown>): void;
}

/** The wall clock. */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** Random version 4 UUIDs from Web Crypto. */
export class RandomUuidGenerator implements IdGenerator {
  next(): string {
    return crypto.randomUUID();
  }
}

/** Schedules work on a Workers `ExecutionContext`, or awaits nothing when none is given. */
export class ExecutionContextScheduler implements BackgroundScheduler {
  constructor(private readonly context: { waitUntil(promise: Promise<unknown>): void } | undefined) {}

  schedule(work: Promise<unknown>): void {
    if (this.context) {
      this.context.waitUntil(work);
    } else {
      void work.catch(() => undefined);
    }
  }
}

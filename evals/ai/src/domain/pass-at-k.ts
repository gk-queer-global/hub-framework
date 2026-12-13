import { InvalidValueError } from './identifiers.ts';

/**
 * Unbiased pass@k estimator from Chen et al. 2021, "Evaluating Large
 * Language Models Trained on Code": with n attempts of which c succeeded,
 * pass@k = 1 - C(n-c, k) / C(n, k). For k = 1 this is c / n.
 * Computed as a running product to stay exact for large n.
 */
export class PassAtK {
  readonly attempts: number;
  readonly successes: number;

  constructor(attempts: number, successes: number) {
    if (!Number.isInteger(attempts) || attempts < 0) throw new InvalidValueError(`attempts must be a whole number, got ${attempts}`);
    if (!Number.isInteger(successes) || successes < 0 || successes > attempts) {
      throw new InvalidValueError(`successes must be a whole number from 0 to ${attempts}, got ${successes}`);
    }
    this.attempts = attempts;
    this.successes = successes;
  }

  /** pass@k, or undefined when fewer than k attempts were made. */
  estimate(k: number): number | undefined {
    if (!Number.isInteger(k) || k < 1) throw new InvalidValueError(`k must be a whole number of at least 1, got ${k}`);
    const n = this.attempts;
    const c = this.successes;
    if (n < k) return undefined;
    if (n - c < k) return 1;
    if (k === 1) return c / n; // exact, avoids rounding in the product below
    let failAll = 1;
    for (let i = n - c + 1; i <= n; i += 1) failAll *= 1 - k / i;
    return 1 - failAll;
  }
}

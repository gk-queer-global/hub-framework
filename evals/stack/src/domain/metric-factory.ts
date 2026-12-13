import type { Metric } from './results.ts';
import { Sample } from './sample.ts';

/** Builds Metric values; sampled metrics report the median as their value. */
export const Metrics = {
  value(key: string, label: string, unit: string, value: number | string | null): Metric {
    return { key, label, unit, value };
  },
  sampled(key: string, label: string, unit: string, values: readonly number[]): Metric {
    if (values.length === 0) return { key, label, unit, value: null };
    const sample = new Sample(values);
    return { key, label, unit, value: sample.median, sample: sample.summary() };
  },
};

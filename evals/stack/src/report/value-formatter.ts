import type { Metric } from '../domain/results.ts';

/** Formats metric values for the Markdown report. */
export class ValueFormatter {
  static number(value: number): string {
    const abs = Math.abs(value);
    const digits = abs === 0 || Number.isInteger(value) ? 0 : abs < 1 ? 3 : abs < 10 ? 2 : abs < 100 ? 1 : 0;
    return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  /** "12.3 (11.9-12.8)" for sampled values with more than one observation. */
  static metric(metric: Metric | undefined): string {
    if (!metric || metric.value === null) return '—';
    if (typeof metric.value === 'string') return metric.value;
    const head = ValueFormatter.number(metric.value);
    const s = metric.sample;
    return s && s.n > 1 ? `${head} (${ValueFormatter.number(s.min)}–${ValueFormatter.number(s.max)})` : head;
  }

  static cell(text: string): string {
    return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  }
}

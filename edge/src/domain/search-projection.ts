import type { AggregateBody } from './aggregate-record.js';

/**
 * Turns the searchable fields of a body into one lower-case string. Stored
 * next to the record so a repository can answer "contains every word"
 * queries with plain substring checks, exactly like the contract asks.
 */
export class SearchProjection {
  constructor(readonly fields: readonly string[]) {}

  project(body: AggregateBody): string {
    return this.fields
      .map((field) => body[field])
      .filter((value): value is string => typeof value === 'string')
      .join('\n')
      .toLowerCase();
  }

  /** Whether `text` (already projected) contains every word. */
  static matches(text: string, words: readonly string[]): boolean {
    return words.every((word) => text.includes(word));
  }
}

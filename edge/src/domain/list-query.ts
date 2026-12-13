import type { AggregateRecord } from './aggregate-record.js';

/** A page of records plus the number of records matching the query. */
export interface Page {
  readonly items: readonly AggregateRecord[];
  readonly total: number;
}

/**
 * What to list: one status, exact-match filters on body fields, words that
 * must all appear in the searchable text, and a window.
 */
export class ListQuery {
  /** Most results one request may ask for. */
  static readonly MAX_LIMIT = 100;
  /** Results returned when the request names no limit. */
  static readonly DEFAULT_LIMIT = 50;

  readonly status: string;
  readonly filters: ReadonlyMap<string, string>;
  readonly words: readonly string[];
  readonly limit: number;
  readonly offset: number;

  constructor(init: {
    readonly status: string;
    readonly filters?: ReadonlyMap<string, string>;
    readonly words?: readonly string[];
    readonly limit?: number;
    readonly offset?: number;
  }) {
    this.status = init.status;
    this.filters = new Map(init.filters ?? []);
    this.words = Object.freeze([...(init.words ?? [])]);
    this.limit = init.limit ?? ListQuery.DEFAULT_LIMIT;
    this.offset = init.offset ?? 0;
  }

  /** Splits free text into lower-case words, dropping duplicates and blanks. */
  static wordsOf(text: string): string[] {
    return [...new Set(text.toLowerCase().split(/\s+/u).filter((word) => word.length > 0))];
  }
}

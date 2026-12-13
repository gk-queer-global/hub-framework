import type { AggregateRecord } from '../domain/aggregate-record.js';
import type { ListQuery, Page } from '../domain/list-query.js';

/**
 * Port: stores and finds records of one aggregate. Adapters: D1
 * ({@link ./d1/d1-aggregate-repository.ts}) and in-memory
 * ({@link ./memory/memory-aggregate-repository.ts}).
 *
 * `searchText` is the {@link SearchProjection} of the body; adapters store it
 * so "contains every word" queries need no JSON parsing.
 */
export interface AggregateRepository {
  /** Adds a new record. */
  insert(record: AggregateRecord, searchText: string): Promise<void>;

  /** The record with this id, or `undefined`. */
  findById(id: string): Promise<AggregateRecord | undefined>;

  /** Records matching the query, newest submission first, plus the total count. */
  list(query: ListQuery): Promise<Page>;

  /**
   * Replaces a record only if its stored version is still `expectedVersion`
   * (optimistic locking). Returns `false` when another write got there first
   * or the record no longer exists.
   */
  replace(record: AggregateRecord, searchText: string, expectedVersion: number): Promise<boolean>;
}

/** Builds a repository for a handler target (the descriptor's `target`). */
export type RepositoryFactory = (target: { readonly name: string; readonly type: string; readonly config: Readonly<Record<string, unknown>> }) => AggregateRepository;

import { AggregateRecord } from '../../domain/aggregate-record.js';
import type { ListQuery, Page } from '../../domain/list-query.js';
import { SearchProjection } from '../../domain/search-projection.js';
import type { AggregateRepository } from '../aggregate-repository.js';

interface Row {
  readonly sequence: number;
  readonly record: AggregateRecord;
  readonly searchText: string;
}

/**
 * {@link AggregateRepository} kept in a Map. Behaves like the D1 adapter
 * (ordering, filters, optimistic locking) and is meant for tests and demos.
 */
export class MemoryAggregateRepository implements AggregateRepository {
  readonly #rows = new Map<string, Row>();
  #sequence = 0;

  async insert(record: AggregateRecord, searchText: string): Promise<void> {
    if (this.#rows.has(record.id)) throw new Error(`record ${record.id} already exists`);
    this.#rows.set(record.id, { sequence: ++this.#sequence, record, searchText });
  }

  async findById(id: string): Promise<AggregateRecord | undefined> {
    return this.#rows.get(id)?.record;
  }

  async list(query: ListQuery): Promise<Page> {
    const matching = [...this.#rows.values()]
      .filter(({ record }) => record.status === query.status)
      .filter(({ record }) => [...query.filters].every(([field, value]) => record.body[field] === value))
      .filter(({ searchText }) => SearchProjection.matches(searchText, query.words))
      .sort((a, b) => b.sequence - a.sequence);
    return {
      items: matching.slice(query.offset, query.offset + query.limit).map(({ record }) => record),
      total: matching.length,
    };
  }

  async replace(record: AggregateRecord, searchText: string, expectedVersion: number): Promise<boolean> {
    const row = this.#rows.get(record.id);
    if (!row || row.record.version !== expectedVersion) return false;
    this.#rows.set(record.id, { ...row, record, searchText });
    return true;
  }
}

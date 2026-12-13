import { randomUUID } from 'node:crypto';

export type ResourceStatus = 'pending' | 'approved' | 'rejected';

/** A stored resource: the submitted body plus what the server adds. */
export interface ReferenceRecord {
  readonly id: string;
  readonly body: Readonly<Record<string, unknown>>;
  status: ResourceStatus;
  readonly createdAt: string;
  updatedAt: string;
  /** Insertion order, so "newest first" is stable when timestamps tie. */
  readonly seq: number;
}

/** Raised when a record cannot be decided because it is not pending. */
export class NotPendingError extends Error {
  constructor(id: string) {
    super(`resource ${id} is not pending`);
    this.name = 'NotPendingError';
  }
}

/** A predicate on records, used for the list's filters. */
export type RecordFilter = (record: ReferenceRecord) => boolean;

/**
 * The in-memory store and moderation rules of the reference implementation.
 * Free of HTTP: the server maps requests onto it.
 */
export class ReferenceDirectory {
  readonly #records = new Map<string, ReferenceRecord>();
  #seq = 0;

  submit(body: Readonly<Record<string, unknown>>): ReferenceRecord {
    const now = new Date().toISOString();
    const record: ReferenceRecord = { id: randomUUID(), body: { ...body }, status: 'pending', createdAt: now, updatedAt: now, seq: ++this.#seq };
    this.#records.set(record.id, record);
    return record;
  }

  get(id: string): ReferenceRecord | undefined {
    return this.#records.get(id);
  }

  /** Records with the status that pass every filter, newest first. */
  list(status: ResourceStatus, filters: readonly RecordFilter[]): ReferenceRecord[] {
    return [...this.#records.values()].filter((record) => record.status === status && filters.every((filter) => filter(record))).sort((a, b) => b.seq - a.seq);
  }

  decide(id: string, to: Exclude<ResourceStatus, 'pending'>): ReferenceRecord | undefined {
    const record = this.#records.get(id);
    if (!record) return undefined;
    if (record.status !== 'pending') throw new NotPendingError(id);
    record.status = to;
    record.updatedAt = new Date().toISOString();
    return record;
  }

  count(status: ResourceStatus, filter: RecordFilter = () => true): number {
    return [...this.#records.values()].filter((record) => record.status === status && filter(record)).length;
  }

  /** The JSON a client sees for a record. */
  static view(record: ReferenceRecord): Record<string, unknown> {
    return { ...record.body, id: record.id, status: record.status, createdAt: record.createdAt, updatedAt: record.updatedAt };
  }
}

/** The member-supplied part of a record: whatever the schema allows. */
export type AggregateBody = Readonly<Record<string, unknown>>;

/** Everything needed to rebuild a record, as stored by a repository. */
export interface AggregateRecordState {
  readonly id: string;
  readonly aggregate: string;
  readonly status: string;
  readonly body: AggregateBody;
  readonly schemaVersion: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** Starts at 1 and grows by one on every change; used for optimistic locking. */
  readonly version: number;
}

/** The JSON shape the HTTP contract returns for a record. */
export type AggregateRecordJson = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/**
 * One stored instance of an aggregate. Immutable: changes return a new
 * record with a higher version.
 */
export class AggregateRecord implements AggregateRecordState {
  readonly id: string;
  readonly aggregate: string;
  readonly status: string;
  readonly body: AggregateBody;
  readonly schemaVersion: string;
  readonly version: number;
  readonly #createdAt: number;
  readonly #updatedAt: number;

  constructor(state: AggregateRecordState) {
    this.id = state.id;
    this.aggregate = state.aggregate;
    this.status = state.status;
    this.body = Object.freeze({ ...state.body });
    this.schemaVersion = state.schemaVersion;
    this.version = state.version;
    this.#createdAt = state.createdAt.getTime();
    this.#updatedAt = state.updatedAt.getTime();
    Object.freeze(this);
  }

  /** A brand new record in its initial state. */
  static create(init: {
    readonly id: string;
    readonly aggregate: string;
    readonly status: string;
    readonly body: AggregateBody;
    readonly schemaVersion: string;
    readonly now: Date;
  }): AggregateRecord {
    return new AggregateRecord({ ...init, createdAt: init.now, updatedAt: init.now, version: 1 });
  }

  /** When the record was submitted (a fresh copy on every read). */
  get createdAt(): Date {
    return new Date(this.#createdAt);
  }

  /** When the record last changed (a fresh copy on every read). */
  get updatedAt(): Date {
    return new Date(this.#updatedAt);
  }

  /** A copy in `status`, stamped with `now`, one version higher. */
  withStatus(status: string, now: Date): AggregateRecord {
    return new AggregateRecord({
      id: this.id,
      aggregate: this.aggregate,
      status,
      body: this.body,
      schemaVersion: this.schemaVersion,
      createdAt: this.createdAt,
      updatedAt: now,
      version: this.version + 1,
    });
  }

  /** The contract's JSON shape: the body plus id, status and RFC 3339 UTC timestamps. */
  toJSON(): AggregateRecordJson {
    return {
      ...this.body,
      id: this.id,
      status: this.status,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
    };
  }
}

import { AggregateRecord } from '../../domain/aggregate-record.js';
import type { ListQuery, Page } from '../../domain/list-query.js';
import type { AggregateRepository } from '../aggregate-repository.js';
import { assertIdentifier, bodyFieldExpression } from './aggregate-table.js';
import type { D1DatabaseLike } from './d1-database.js';

interface RecordRow {
  readonly id: string;
  readonly status: string;
  readonly body: string;
  readonly schema_version: string;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
}

const COLUMNS = 'id, status, body, schema_version, version, created_at, updated_at';

/**
 * {@link AggregateRepository} on Cloudflare D1 (SQLite). One table per
 * aggregate, laid out by {@link aggregateTableSql}. Every value is bound as
 * a parameter; table and field names are checked identifiers.
 *
 * Search uses `instr()` on the stored lower-case projection, which matches
 * the contract's "contains every word" exactly (substring, any case).
 * FTS5 would match whole tokens or prefixes instead, so it is not used.
 */
export class D1AggregateRepository implements AggregateRepository {
  readonly #table: string;

  constructor(
    private readonly db: D1DatabaseLike,
    table: string,
    private readonly aggregate: string = table,
  ) {
    this.#table = assertIdentifier('table', table);
  }

  async insert(record: AggregateRecord, searchText: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO ${this.#table} (id, status, body, search_text, schema_version, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        record.id,
        record.status,
        JSON.stringify(record.body),
        searchText,
        record.schemaVersion,
        record.version,
        record.createdAt.toISOString(),
        record.updatedAt.toISOString(),
      )
      .run();
  }

  async findById(id: string): Promise<AggregateRecord | undefined> {
    const row = await this.db.prepare(`SELECT ${COLUMNS} FROM ${this.#table} WHERE id = ?`).bind(id).first<RecordRow>();
    return row ? this.#toRecord(row) : undefined;
  }

  async list(query: ListQuery): Promise<Page> {
    const conditions = ['status = ?'];
    const values: unknown[] = [query.status];
    for (const [field, value] of query.filters) {
      conditions.push(`${bodyFieldExpression(field)} = ?`);
      values.push(value);
    }
    for (const word of query.words) {
      conditions.push('instr(search_text, ?) > 0');
      values.push(word);
    }
    const where = conditions.join(' AND ');
    const [count, rows] = await this.db.batch<Record<string, unknown>>([
      this.db.prepare(`SELECT COUNT(*) AS total FROM ${this.#table} WHERE ${where}`).bind(...values),
      this.db.prepare(`SELECT ${COLUMNS} FROM ${this.#table} WHERE ${where} ORDER BY seq DESC LIMIT ? OFFSET ?`).bind(...values, query.limit, query.offset),
    ]);
    const total = Number(count?.results?.[0]?.['total'] ?? 0);
    return { items: ((rows?.results ?? []) as unknown as RecordRow[]).map((row) => this.#toRecord(row)), total };
  }

  async replace(record: AggregateRecord, searchText: string, expectedVersion: number): Promise<boolean> {
    const result = await this.db
      .prepare(`UPDATE ${this.#table} SET status = ?, body = ?, search_text = ?, schema_version = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?`)
      .bind(record.status, JSON.stringify(record.body), searchText, record.schemaVersion, record.version, record.updatedAt.toISOString(), record.id, expectedVersion)
      .run();
    return (result.meta.changes ?? 0) === 1;
  }

  #toRecord(row: RecordRow): AggregateRecord {
    return new AggregateRecord({
      id: row.id,
      aggregate: this.aggregate,
      status: row.status,
      body: JSON.parse(row.body) as Record<string, unknown>,
      schemaVersion: row.schema_version,
      version: Number(row.version),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}

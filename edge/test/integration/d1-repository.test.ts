import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { AggregateRecord, ConfigurationError, ListQuery } from '../../src/index.js';
import { D1AggregateRepository, aggregateTableSql, d1RepositoryFactory } from '../../src/persistence/d1/index.js';
import { describeRepositoryContract } from '../support/repository-contract.js';
import { freshTable } from './database.js';

describeRepositoryContract('D1AggregateRepository on local D1', async () => new D1AggregateRepository(env.DB, await freshTable()));

describe('D1 table layout', () => {
  it('creates the table, the status index and one index per filter field', async () => {
    const table = await freshTable(['kind']);
    const { results } = await env.DB.prepare(`SELECT name, type FROM sqlite_master WHERE tbl_name = ? ORDER BY name`).bind(table).all<{ name: string; type: string }>();
    expect(results.map((row) => row.name)).toEqual(expect.arrayContaining([table, `${table}_status_seq`, `${table}_status_kind_seq`]));
  });

  it('uses the filter index for status + kind queries', async () => {
    const table = await freshTable(['kind']);
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT id FROM ${table} WHERE status = ? AND json_extract(body, '$.kind') = ? ORDER BY seq DESC`)
      .bind('approved', 'event')
      .all<{ detail: string }>();
    expect(results.map((row) => row.detail).join(' ')).toContain(`${table}_status_kind_seq`);
  });

  it('refuses unsafe table and field names before building SQL', () => {
    expect(() => aggregateTableSql('resource; DROP TABLE x')).toThrow(ConfigurationError);
    expect(() => aggregateTableSql('resource', { indexedFields: ["kind') --"] })).toThrow(ConfigurationError);
    expect(() => new D1AggregateRepository(env.DB, 'bad name')).toThrow(ConfigurationError);
  });

  it('stores the body as JSON and rejects a duplicate id', async () => {
    const table = await freshTable();
    const repository = new D1AggregateRepository(env.DB, table);
    const record = AggregateRecord.create({ id: 'dup', aggregate: 'resource', status: 'pending', body: { title: 'Ünïcode ✓', kind: 'event' }, schemaVersion: 'v1', now: new Date() });
    await repository.insert(record, 'ünïcode ✓');
    await expect(repository.insert(record, '')).rejects.toThrow();
    const row = await env.DB.prepare(`SELECT json_extract(body, '$.title') AS title FROM ${table} WHERE id = 'dup'`).first<{ title: string }>();
    expect(row?.title).toBe('Ünïcode ✓');
    const page = await repository.list(new ListQuery({ status: 'pending', words: ['ünïcode'] }));
    expect(page.total).toBe(1);
  });

  it('builds repositories from descriptor targets through d1RepositoryFactory', async () => {
    const table = await freshTable();
    const factory = d1RepositoryFactory(env as unknown as Record<string, unknown>);
    expect(factory({ name: 'persist', type: 'D1', config: { binding: 'DB', table } })).toBeInstanceOf(D1AggregateRepository);
    expect(() => factory({ name: 'persist', type: 'D1', config: { binding: 'NOPE', table } })).toThrow(/not available/u);
    expect(() => factory({ name: 'persist', type: 'D1', config: {} })).toThrow(/config.binding/u);
  });
});

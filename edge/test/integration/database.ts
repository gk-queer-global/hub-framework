import { env } from 'cloudflare:workers';
import { aggregateTableSql } from '../../src/persistence/d1/index.js';

let tables = 0;

/** Creates a fresh, uniquely named aggregate table in the local D1 database. */
export async function freshTable(indexedFields: readonly string[] = ['kind']): Promise<string> {
  tables += 1;
  const table = `resource_${Date.now().toString(36)}_${tables}`;
  for (const statement of aggregateTableSql(table, { indexedFields })) await env.DB.prepare(statement).run();
  return table;
}

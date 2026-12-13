import { ConfigurationError } from '../../core/errors.js';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** Checks a table or field name before it is put into SQL text. */
export function assertIdentifier(kind: string, value: string): string {
  if (!IDENTIFIER.test(value)) throw new ConfigurationError(`${kind} "${value}" must match ${IDENTIFIER.source}`);
  return value;
}

/** The SQL expression that reads one body field. */
export function bodyFieldExpression(field: string): string {
  return `json_extract(body, '$.${assertIdentifier('field', field)}')`;
}

/**
 * The table layout {@link D1AggregateRepository} expects, as SQL statements.
 * Apps copy this into a D1 migration file (`migrations/0001_*.sql`) so
 * `wrangler d1 migrations apply` creates it; tests run it directly.
 *
 * - `seq` orders submissions (newest first) even when timestamps tie.
 * - `search_text` holds the lower-cased searchable fields.
 * - one index per filter field speeds up "status + filter, newest first".
 */
export function aggregateTableSql(table: string, options: { readonly indexedFields?: readonly string[] } = {}): string[] {
  const name = assertIdentifier('table', table);
  return [
    `CREATE TABLE IF NOT EXISTS ${name} (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body)),
  search_text TEXT NOT NULL DEFAULT '',
  schema_version TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS ${name}_status_seq ON ${name} (status, seq DESC)`,
    ...(options.indexedFields ?? []).map(
      (field) => `CREATE INDEX IF NOT EXISTS ${name}_status_${assertIdentifier('field', field)}_seq ON ${name} (status, ${bodyFieldExpression(field)}, seq DESC)`,
    ),
  ];
}

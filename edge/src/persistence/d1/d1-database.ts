/**
 * The slice of the Workers `D1Database` API the adapter uses. Declared here
 * so the library does not depend on global Workers types; a real
 * `D1Database` binding satisfies it structurally.
 */
export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<D1ResultLike<T>[]>;
  exec?(query: string): Promise<unknown>;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
  run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
}

export interface D1ResultLike<T = unknown> {
  readonly results?: T[];
  readonly meta: { readonly changes?: number };
}

import type { RecordFilter, ReferenceDirectory } from './reference-directory.ts';

/** What a behaviour's route sees of a request. */
export interface ReferenceRequest {
  readonly method: string;
  readonly path: string;
  readonly params: URLSearchParams;
  readonly isAdmin: boolean;
}

export interface ReferenceResponse {
  readonly status: number;
  readonly body?: unknown;
}

export type JsonSchema = Record<string, unknown>;

/**
 * One change to the contract's reference implementation: a task's
 * reference solution or a seeded bug. Every hook is optional; the server
 * applies the hooks of all its behaviours in order.
 */
export interface ReferenceBehaviour {
  readonly name: string;
  /** Returns the submission schema to validate with (for example with a new property). */
  extendSchema?(schema: JsonSchema): JsonSchema;
  /** Rewrites a submitted body before validation (for example trimming). */
  normalize?(body: unknown): unknown;
  /** An extra filter for the public and admin list, from the query string. */
  listFilter?(params: URLSearchParams): RecordFilter | undefined;
  /** Replaces the contract's "every word" search rule. */
  matchWords?(text: string, words: readonly string[]): boolean;
  /** Answers a request before the contract routes; `undefined` falls through. */
  route?(request: ReferenceRequest, directory: ReferenceDirectory): ReferenceResponse | undefined;
}

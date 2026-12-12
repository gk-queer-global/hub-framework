import { ValidationError, type ValidationIssue } from '../core/errors.js';
import { ListQuery } from '../domain/list-query.js';
import type { AggregateDefinition } from '../domain/aggregate-definition.js';

/** Longest `q` value accepted. */
const MAX_QUERY_LENGTH = 200;
/** Most words in `q`; keeps generated SQL well under D1's bound-parameter limit. */
const MAX_WORDS = 10;

/**
 * Reads list parameters from a URL: `status`, `q`, `limit`, `offset` and one
 * parameter per filter field the descriptor declares. Unknown parameters are
 * ignored. The status is not checked here; the service authorizes it first
 * so callers without rights get 401 rather than learning which states exist.
 */
export class QueryParser {
  constructor(private readonly definition: AggregateDefinition) {}

  parse(params: URLSearchParams): ListQuery {
    const issues: ValidationIssue[] = [];
    const text = params.get('q') ?? '';
    if (text.length > MAX_QUERY_LENGTH) issues.push({ path: '/q', keyword: 'maxLength', message: `q must be at most ${MAX_QUERY_LENGTH} characters long.` });
    const words = ListQuery.wordsOf(text);
    if (words.length > MAX_WORDS) issues.push({ path: '/q', keyword: 'maxItems', message: `q may contain at most ${MAX_WORDS} words.` });

    const filters = new Map<string, string>();
    for (const field of this.definition.filterFields) {
      const value = params.get(field);
      if (value !== null && value !== '') filters.set(field, value);
    }

    const limit = this.#integer(params, 'limit', ListQuery.DEFAULT_LIMIT, 1, ListQuery.MAX_LIMIT, issues);
    const offset = this.#integer(params, 'offset', 0, 0, Number.MAX_SAFE_INTEGER, issues);
    if (issues.length > 0) throw new ValidationError(issues);

    return new ListQuery({
      status: params.get('status') || this.definition.lifecycle.defaultListState,
      filters,
      words,
      limit,
      offset,
    });
  }

  #integer(params: URLSearchParams, name: string, fallback: number, min: number, max: number, issues: ValidationIssue[]): number {
    const raw = params.get(name);
    if (raw === null || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      issues.push({ path: `/${name}`, keyword: 'range', message: `${name} must be a whole number from ${min} to ${max}.` });
      return fallback;
    }
    return value;
  }
}

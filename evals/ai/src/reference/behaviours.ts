import type { JsonSchema, ReferenceBehaviour, ReferenceRequest, ReferenceResponse } from './reference-behaviour.ts';
import type { ReferenceDirectory } from './reference-directory.ts';

/** Reference solution of `add-field`: optional `contactEmail` (email format, at most 254 characters). */
export class ContactEmailField implements ReferenceBehaviour {
  readonly name = 'contact-email-field';

  extendSchema(schema: JsonSchema): JsonSchema {
    const properties = (schema['properties'] ?? {}) as Record<string, unknown>;
    return { ...schema, properties: { ...properties, contactEmail: { type: 'string', format: 'email', maxLength: 254 } } };
  }
}

/** Reference solution of `add-filter`: `location=<text>` keeps records whose location contains the text, ignoring case. */
export class LocationFilter implements ReferenceBehaviour {
  readonly name = 'location-filter';

  listFilter(params: URLSearchParams) {
    const text = params.get('location');
    if (text === null || text === '') return undefined;
    const needle = text.toLowerCase();
    return (record: { body: Readonly<Record<string, unknown>> }): boolean => {
      const location = record.body['location'];
      return typeof location === 'string' && location.toLowerCase().includes(needle);
    };
  }
}

/** The seeded bug of `fix-bug`: search matches records containing ANY word instead of EVERY word. */
export class AnyWordSearch implements ReferenceBehaviour {
  readonly name = 'any-word-search (seeded bug)';

  matchWords(text: string, words: readonly string[]): boolean {
    return words.length === 0 || words.some((word) => text.includes(word));
  }
}

/** Reference solution of `fix-bug`: the contract's own rule, every word must appear. */
export class EveryWordSearch implements ReferenceBehaviour {
  readonly name = 'every-word-search';

  matchWords(text: string, words: readonly string[]): boolean {
    return words.every((word) => text.includes(word));
  }
}

/**
 * Reference solution of `add-endpoint`: `GET /api/resource/stats` answers
 * approved and (for admins only) pending counts, and approved counts for
 * every kind, zeros included.
 */
export class StatsEndpoint implements ReferenceBehaviour {
  readonly name = 'stats-endpoint';
  readonly #kinds: readonly string[];

  constructor(kinds: readonly string[]) {
    this.#kinds = Object.freeze([...kinds]);
  }

  route(request: ReferenceRequest, directory: ReferenceDirectory): ReferenceResponse | undefined {
    if (request.path !== '/api/resource/stats') return undefined;
    if (request.method !== 'GET') return { status: 405, body: { error: 'method_not_allowed' } };
    const byKind = Object.fromEntries(this.#kinds.map((kind) => [kind, directory.count('approved', (record) => record.body['kind'] === kind)]));
    return {
      status: 200,
      body: { approved: directory.count('approved'), ...(request.isAdmin ? { pending: directory.count('pending') } : {}), byKind },
    };
  }
}

/** Reference solution of `tighten-validation`: the title is trimmed before validation and storage. */
export class TrimmedTitle implements ReferenceBehaviour {
  readonly name = 'trimmed-title';

  normalize(body: unknown): unknown {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
    const record = body as Record<string, unknown>;
    return typeof record['title'] === 'string' ? { ...record, title: record['title'].trim() } : body;
  }
}

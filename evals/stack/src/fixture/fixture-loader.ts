import type { FixtureSpec, LoadedFixture, Submission } from './fixture.ts';

export class FixtureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FixtureError';
  }
}

/**
 * Loads a FixtureSpec through the public contract only (POST /api/resource,
 * then admin POST /api/resource/<id>/approve), so every stack holds the same
 * records whatever its storage, and checks the result with GET queries.
 */
export class FixtureLoader {
  readonly #concurrency: number;

  constructor(options: { concurrency?: number } = {}) {
    this.#concurrency = options.concurrency ?? 8;
  }

  async load(baseUrl: string, adminToken: string, spec: FixtureSpec): Promise<LoadedFixture> {
    const started = performance.now();
    const { approved, pending } = spec.submissions();
    const approvedIds = await this.#inBatches(approved, (s) => this.#submit(baseUrl, s));
    const pendingIds = await this.#inBatches(pending, (s) => this.#submit(baseUrl, s));
    await this.#inBatches(approvedIds, (id) => this.#approve(baseUrl, adminToken, id));
    const searchMatches = await this.#total(baseUrl, `/api/resource?q=${encodeURIComponent(spec.searchQuery)}&limit=1`);
    if (searchMatches < spec.expectedSearchMatches) {
      throw new FixtureError(`search "${spec.searchQuery}" found ${searchMatches} records, expected at least ${spec.expectedSearchMatches}`);
    }
    const approvedTotal = await this.#total(baseUrl, '/api/resource?limit=1');
    if (approvedTotal < spec.approved) throw new FixtureError(`list total is ${approvedTotal}, expected at least ${spec.approved}`);
    return { approvedIds, pendingIds, searchQuery: spec.searchQuery, searchMatches, loadMs: performance.now() - started };
  }

  async #submit(baseUrl: string, submission: Submission): Promise<string> {
    const response = await fetch(`${baseUrl}/api/resource`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(submission),
    });
    const body = (await response.json()) as { id?: unknown };
    if (response.status !== 201 || typeof body.id !== 'string') throw new FixtureError(`submit returned ${response.status}: ${JSON.stringify(body)}`);
    return body.id;
  }

  async #approve(baseUrl: string, adminToken: string, id: string): Promise<string> {
    const response = await fetch(`${baseUrl}/api/resource/${id}/approve`, { method: 'POST', headers: { authorization: `Bearer ${adminToken}` } });
    await response.arrayBuffer();
    if (response.status !== 200) throw new FixtureError(`approve ${id} returned ${response.status}`);
    return id;
  }

  async #total(baseUrl: string, path: string): Promise<number> {
    const response = await fetch(`${baseUrl}${path}`);
    const body = (await response.json()) as { total?: unknown };
    if (response.status !== 200 || typeof body.total !== 'number') throw new FixtureError(`GET ${path} returned ${response.status}`);
    return body.total;
  }

  async #inBatches<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index] as T);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.#concurrency, items.length) }, worker));
    return results;
  }
}

import type { LoadedFixture } from '../fixture/fixture.ts';
import { SeededRandom } from '../fixture/seeded-random.ts';
import type { LoadRequest, RequestPlan } from '../ports/load-generator.ts';

/** The same request every time. */
export class FixedRequestPlan implements RequestPlan {
  readonly name: string;
  readonly expectedStatus: number;
  readonly #request: LoadRequest;

  constructor(name: string, request: LoadRequest, expectedStatus = 200) {
    this.name = name;
    this.#request = request;
    this.expectedStatus = expectedStatus;
  }

  request(): LoadRequest {
    return this.#request;
  }
}

/** GET /api/resource/<id>, cycling through the fixture's approved ids. */
export class RotatingIdPlan implements RequestPlan {
  readonly name = 'get-by-id';
  readonly expectedStatus = 200;
  readonly #ids: readonly string[];

  constructor(ids: readonly string[]) {
    if (ids.length === 0) throw new RangeError('rotating id plan needs at least one id');
    this.#ids = ids;
  }

  request(index: number): LoadRequest {
    return { method: 'GET', path: `/api/resource/${this.#ids[index % this.#ids.length]}` };
  }
}

/** POST /api/resource with a small set of pre-built valid bodies (seeded, so both stacks get the same). */
export class SubmissionPlan implements RequestPlan {
  readonly name = 'submit';
  readonly expectedStatus = 201;
  readonly #bodies: readonly string[];

  constructor(seed = 99, variants = 64) {
    const random = new SeededRandom(seed);
    const kinds = ['medical', 'financial', 'business', 'event', 'legal', 'housing', 'community'];
    this.#bodies = Array.from({ length: variants }, (_, i) => JSON.stringify({
      title: `Load test submission ${i}`,
      kind: random.pick(kinds),
      location: 'Albany, NY',
      link: `https://example.org/load/${i}`,
      description: `Submitted by the stack evaluation write benchmark, variant ${i}.`,
    }));
  }

  request(index: number): LoadRequest {
    return { method: 'POST', path: '/api/resource', headers: { 'content-type': 'application/json' }, body: this.#bodies[index % this.#bodies.length]! };
  }
}

export interface EndpointDefinition {
  readonly key: string;
  readonly label: string;
  readonly kind: 'read' | 'write';
  plan(fixture: LoadedFixture, listLimit: number): RequestPlan;
}

/** The API endpoints every stack is loaded on, in run order (writes last so they don't change the read data set). */
export const API_ENDPOINTS: readonly EndpointDefinition[] = [
  {
    key: 'list', label: 'GET /api/resource (list)', kind: 'read',
    plan: (_f, limit) => new FixedRequestPlan('list', { method: 'GET', path: `/api/resource?limit=${limit}` }),
  },
  {
    key: 'search', label: 'GET /api/resource?q=<two words> (search)', kind: 'read',
    plan: (f, limit) => new FixedRequestPlan('search', { method: 'GET', path: `/api/resource?q=${encodeURIComponent(f.searchQuery)}&limit=${limit}` }),
  },
  { key: 'get', label: 'GET /api/resource/<id>', kind: 'read', plan: (f) => new RotatingIdPlan(f.approvedIds) },
  { key: 'write', label: 'POST /api/resource (write)', kind: 'write', plan: () => new SubmissionPlan() },
];

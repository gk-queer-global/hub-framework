import resourceSchema from '../../../aggregates/resource/resource.schema.json' with { type: 'json' };
import {
  BearerTokenAuthenticator,
  CfWorkerSchemaValidatorFactory,
  Hub,
  MemoryLogger,
  RepositoryRegistry,
  SchemaRegistry,
  parseAggregateDescriptor,
  type AggregateDescriptor,
  type AggregateRepository,
  type BackgroundScheduler,
  type Clock,
  type IdGenerator,
} from '../../src/index.js';

/** The admin token every test hub accepts. */
export const ADMIN_TOKEN = 'test-admin-token-0123456789';

/** The contract's Resource schema, read from the repository's single copy. */
export const RESOURCE_SCHEMA = resourceSchema as Readonly<Record<string, unknown>>;

/** A descriptor for the contract's Resource aggregate, shaped like the Go hub's YAML. */
export const RESOURCE_DESCRIPTOR_DOCUMENT = {
  apiVersion: 'v1',
  specType: 'Aggregate',
  spec: {
    name: 'resource',
    apiName: 'api',
    isPublic: true,
    schemaName: 'Resource',
    schemaVersion: 'v1.0.0',
    lifecycle: {
      initial: 'pending',
      states: ['pending', 'approved', 'rejected'],
      public: ['approved'],
      transitions: [
        { name: 'approve', from: ['pending'], to: 'approved' },
        { name: 'reject', from: ['pending'], to: 'rejected' },
      ],
    },
    query: { search: ['title', 'description'], filters: ['kind'] },
    handlers: [
      {
        methods: ['GET', 'POST'],
        inbound: [{ name: 'RequestLogger', type: 'RequestLogger', precedence: 1, config: { logAtLevel: 'DEBUG' } }],
        outbound: [{ name: 'ResponseCodeLogger', type: 'ResponseLogger', precedence: 32000, onError: 'LogAndIgnore', config: { logAtLevel: 'DEBUG' } }],
        target: { name: 'persistResource', type: 'Test', config: {} },
      },
    ],
  },
} as const;

export const RESOURCE_DESCRIPTOR: AggregateDescriptor = parseAggregateDescriptor(RESOURCE_DESCRIPTOR_DOCUMENT);

/** A clock that only moves when told to. */
export class FixedClock implements Clock {
  constructor(private current = new Date('2026-12-01T12:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}

/** Ids 00000000-0000-4000-8000-000000000001, ...2, and so on. */
export class SequentialIds implements IdGenerator {
  #next = 0;

  next(): string {
    this.#next += 1;
    return `00000000-0000-4000-8000-${this.#next.toString().padStart(12, '0')}`;
  }
}

/** Collects scheduled background work so tests can await it. */
export class CollectingScheduler implements BackgroundScheduler {
  readonly pending: Promise<unknown>[] = [];

  schedule(work: Promise<unknown>): void {
    this.pending.push(work);
  }

  async flush(): Promise<void> {
    await Promise.allSettled(this.pending);
  }
}

/** A schema registry holding the contract schema. */
export function resourceSchemas(): SchemaRegistry {
  return new SchemaRegistry(new CfWorkerSchemaValidatorFactory()).register('Resource', 'v1.0.0', RESOURCE_SCHEMA);
}

/** A hub serving the Resource aggregate from the given repository. */
export function buildResourceHub(repository: AggregateRepository, options: { clock?: Clock; logger?: MemoryLogger; ids?: IdGenerator } = {}): Hub {
  return Hub.create({
    descriptors: [RESOURCE_DESCRIPTOR],
    schemas: resourceSchemas(),
    repositories: new RepositoryRegistry().register('Test', () => repository),
    authenticator: new BearerTokenAuthenticator(ADMIN_TOKEN),
    logger: options.logger ?? new MemoryLogger(),
    clock: options.clock ?? new FixedClock(),
    ids: options.ids ?? new SequentialIds(),
  });
}

/** Builds a request against a test origin. */
export function request(method: string, path: string, init: { json?: unknown; body?: string; token?: string } = {}): Request {
  const headers = new Headers();
  if (init.token !== undefined) headers.set('Authorization', `Bearer ${init.token}`);
  let body: string | undefined = init.body;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set('Content-Type', 'application/json');
  }
  return new Request(`https://hub.test${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
}

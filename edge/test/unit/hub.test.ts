import { describe, expect, it } from 'vitest';
import {
  BearerTokenAuthenticator,
  ConfigurationError,
  Hub,
  MemoryAggregateRepository,
  MemoryLogger,
  RepositoryRegistry,
  parseAggregateDescriptor,
} from '../../src/index.js';
import { describeHubContract } from '../support/hub-contract.js';
import { ADMIN_TOKEN, RESOURCE_DESCRIPTOR, RESOURCE_DESCRIPTOR_DOCUMENT, buildResourceHub, request, resourceSchemas } from '../support/fixtures.js';

describeHubContract('Hub with the in-memory repository', () => buildResourceHub(new MemoryAggregateRepository()));

describe('Hub', () => {
  it('owns the health path and its API names only', () => {
    const hub = buildResourceHub(new MemoryAggregateRepository());
    expect(hub.owns(new URL('https://x.test/health'))).toBe(true);
    expect(hub.owns(new URL('https://x.test/api/resource'))).toBe(true);
    expect(hub.owns(new URL('https://x.test/API/anything'))).toBe(true);
    expect(hub.owns(new URL('https://x.test/'))).toBe(false);
    expect(hub.owns(new URL('https://x.test/resources/1'))).toBe(false);
  });

  it('exposes the aggregate service for in-process callers', async () => {
    const hub = buildResourceHub(new MemoryAggregateRepository());
    const record = await hub.service('api', 'resource').submit({ title: 'From a page', kind: 'event' });
    const response = await hub.handle(request('GET', `/api/resource/${record.id}`, { token: ADMIN_TOKEN }));
    expect(response.status).toBe(200);
    expect(() => hub.service('api', 'missing')).toThrow(ConfigurationError);
  });

  it('runs inbound and outbound steps, logging error responses too', async () => {
    const logger = new MemoryLogger();
    const hub = buildResourceHub(new MemoryAggregateRepository(), { logger });
    await hub.handle(request('GET', '/api/resource/unknown'));
    expect(logger.entries.map((entry) => [entry.message, entry.fields['responseCode']])).toEqual([
      ['RequestLogger', undefined],
      ['ResponseCodeLogger', '404'],
    ]);
  });

  it('refuses oversized bodies with 413', async () => {
    const hub = Hub.create({
      descriptors: [RESOURCE_DESCRIPTOR],
      schemas: resourceSchemas(),
      repositories: new RepositoryRegistry().register('Test', () => new MemoryAggregateRepository()),
      authenticator: new BearerTokenAuthenticator(ADMIN_TOKEN),
      logger: new MemoryLogger(),
      maxBodyBytes: 32,
    });
    const response = await hub.handle(request('POST', '/api/resource', { json: { title: 'x'.repeat(40), kind: 'event' } }));
    expect(response.status).toBe(413);
  });

  it('only offers operations for methods its handlers list', async () => {
    const document = structuredClone(RESOURCE_DESCRIPTOR_DOCUMENT) as unknown as { spec: { handlers: { methods: string[] }[] } };
    (document.spec.handlers[0] as { methods: string[] }).methods = ['GET'];
    const hub = Hub.create({
      descriptors: [parseAggregateDescriptor(document)],
      schemas: resourceSchemas(),
      repositories: new RepositoryRegistry().register('Test', () => new MemoryAggregateRepository()),
      authenticator: new BearerTokenAuthenticator(ADMIN_TOKEN),
      logger: new MemoryLogger(),
    });
    const response = await hub.handle(request('POST', '/api/resource', { json: { title: 'Read only', kind: 'event' } }));
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
    expect((await hub.handle(request('POST', '/api/resource/x/approve', { token: ADMIN_TOKEN }))).status).toBe(404);
  });

  it('refuses misconfiguration at assembly time', () => {
    const base = {
      schemas: resourceSchemas(),
      repositories: new RepositoryRegistry().register('Test', () => new MemoryAggregateRepository()),
      authenticator: new BearerTokenAuthenticator(ADMIN_TOKEN),
    };
    expect(() => Hub.create({ ...base, descriptors: [RESOURCE_DESCRIPTOR, RESOURCE_DESCRIPTOR] })).toThrow(/registered twice/u);
    const badQuery = { ...RESOURCE_DESCRIPTOR, query: { search: ['nickname'], filters: [] } };
    expect(() => Hub.create({ ...base, descriptors: [badQuery] })).toThrow(/not a property/u);
    const badTarget = { ...RESOURCE_DESCRIPTOR, handlers: RESOURCE_DESCRIPTOR.handlers.map((handler) => ({ ...handler, target: { ...handler.target, type: 'Nope' } })) };
    expect(() => Hub.create({ ...base, descriptors: [badTarget] })).toThrow(/unknown type "Nope"/u);
  });
});

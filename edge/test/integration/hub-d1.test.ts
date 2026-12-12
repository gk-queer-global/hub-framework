import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { BearerTokenAuthenticator, Hub, MemoryLogger, RepositoryRegistry } from '../../src/index.js';
import { D1AggregateRepository, d1RepositoryFactory } from '../../src/persistence/d1/index.js';
import { ADMIN_TOKEN, RESOURCE_DESCRIPTOR, buildResourceHub, request, resourceSchemas } from '../support/fixtures.js';
import { describeHubContract } from '../support/hub-contract.js';
import { freshTable } from './database.js';

describeHubContract('Hub on local D1 inside workerd', async () => buildResourceHub(new D1AggregateRepository(env.DB, await freshTable())));

describe('Hub wired the way a Worker wires it', () => {
  it('resolves a D1 target from the descriptor and serves concurrent approvals consistently', async () => {
    const table = await freshTable();
    const descriptor = {
      ...RESOURCE_DESCRIPTOR,
      handlers: RESOURCE_DESCRIPTOR.handlers.map((handler) => ({ ...handler, target: { name: 'persistResource', type: 'D1', config: { binding: 'DB', table } } })),
    };
    const hub = Hub.create({
      descriptors: [descriptor],
      schemas: resourceSchemas(),
      repositories: new RepositoryRegistry().register('D1', d1RepositoryFactory(env as unknown as Record<string, unknown>)),
      authenticator: new BearerTokenAuthenticator(ADMIN_TOKEN),
      logger: new MemoryLogger(),
    });
    const created = (await (await hub.handle(request('POST', '/api/resource', { json: { title: 'Race me', kind: 'event' } }))).json()) as { id: string };
    const outcomes = await Promise.all(
      ['approve', 'reject', 'approve', 'reject'].map(async (action) => (await hub.handle(request('POST', `/api/resource/${created.id}/${action}`, { token: ADMIN_TOKEN }))).status),
    );
    expect(outcomes.filter((status) => status === 200)).toHaveLength(1);
    expect(outcomes.filter((status) => status === 409)).toHaveLength(3);
    const stored = await env.DB.prepare(`SELECT version FROM ${table} WHERE id = ?`).bind(created.id).first<{ version: number }>();
    expect(stored?.version).toBe(2);
  });
});

import { describe, expect, it } from 'vitest';
import type { Hub } from '../../src/index.js';
import { ADMIN_TOKEN, request } from './fixtures.js';

const json = async (response: Response): Promise<Record<string, unknown>> => (await response.json()) as Record<string, unknown>;

const ids = (body: Record<string, unknown>): string[] => (body['items'] as { id: string }[]).map((item) => item.id);

/**
 * The conformance contract (conformance/README.md) replayed in-process
 * against a hub, so a regression shows up in seconds without starting a
 * server. The YAML cases still run end to end against the real Worker.
 */
export function describeHubContract(name: string, makeHub: () => Promise<Hub> | Hub): void {
  describe(`${name} follows the HTTP contract`, () => {
    it('answers the health check', async () => {
      const hub = await makeHub();
      const response = await hub.handle(request('GET', '/health'));
      expect(response.status).toBe(200);
      expect(await json(response)).toEqual({ status: 'ok' });
    });

    it('stores submissions as pending and hides them from the public', async () => {
      const hub = await makeHub();
      const created = await hub.handle(request('POST', '/api/resource', { json: { title: 'Trans health clinic', kind: 'medical', location: 'Albany, NY' } }));
      expect(created.status).toBe(201);
      const body = await json(created);
      expect(body).toMatchObject({ title: 'Trans health clinic', kind: 'medical', status: 'pending' });
      expect(body['id']).toMatch(/^[0-9a-fA-F-]{36}$/u);
      expect(body['createdAt']).toBe(body['updatedAt']);
      const id = body['id'] as string;
      expect((await hub.handle(request('GET', `/api/resource/${id}`))).status).toBe(404);
      expect(ids(await json(await hub.handle(request('GET', '/api/resource'))))).not.toContain(id);
      expect((await hub.handle(request('GET', `/api/resource/${id}`, { token: ADMIN_TOKEN }))).status).toBe(200);
    });

    it.each([
      ['missing title', { kind: 'medical' }],
      ['title too short', { title: 'ab', kind: 'medical' }],
      ['unknown kind', { title: 'Something', kind: 'spaceship' }],
      ['http link', { title: 'Something', kind: 'event', link: 'http://example.org' }],
      ['member-set status', { title: 'Something', kind: 'event', status: 'approved' }],
      ['member-set id', { title: 'Something', kind: 'event', id: '00000000-0000-0000-0000-000000000000' }],
      ['array body', [1, 2]],
    ])('refuses a submission with %s', async (_label, payload) => {
      const hub = await makeHub();
      const response = await hub.handle(request('POST', '/api/resource', { json: payload }));
      expect(response.status).toBe(400);
      const body = await json(response);
      expect(body['error']).toBe('validation');
      expect((body['details'] as unknown[]).length).toBeGreaterThan(0);
    });

    it('refuses a body that is not JSON', async () => {
      const hub = await makeHub();
      const response = await hub.handle(request('POST', '/api/resource', { body: 'not json' }));
      expect(response.status).toBe(400);
      expect(await json(response)).toMatchObject({ error: 'validation' });
    });

    it('approves, then refuses a second transition with 409', async () => {
      const hub = await makeHub();
      const id = (await json(await hub.handle(request('POST', '/api/resource', { json: { title: 'Business mixer', kind: 'business' } }))))['id'] as string;
      const queue = await json(await hub.handle(request('GET', '/api/resource?status=pending', { token: ADMIN_TOKEN })));
      expect(ids(queue)).toContain(id);
      const approved = await hub.handle(request('POST', `/api/resource/${id}/approve`, { token: ADMIN_TOKEN }));
      expect(approved.status).toBe(200);
      expect(await json(approved)).toMatchObject({ id, status: 'approved' });
      expect((await hub.handle(request('GET', `/api/resource/${id}`))).status).toBe(200);
      expect((await hub.handle(request('POST', `/api/resource/${id}/approve`, { token: ADMIN_TOKEN }))).status).toBe(409);
      expect((await hub.handle(request('POST', `/api/resource/${id}/reject`, { token: ADMIN_TOKEN }))).status).toBe(409);
    });

    it('keeps rejected records hidden but visible to admins under rejected', async () => {
      const hub = await makeHub();
      const id = (await json(await hub.handle(request('POST', '/api/resource', { json: { title: 'Spam listing', kind: 'community' } }))))['id'] as string;
      expect((await hub.handle(request('POST', `/api/resource/${id}/reject`, { token: ADMIN_TOKEN }))).status).toBe(200);
      expect((await hub.handle(request('GET', `/api/resource/${id}`))).status).toBe(404);
      expect(ids(await json(await hub.handle(request('GET', '/api/resource?status=rejected', { token: ADMIN_TOKEN }))))).toContain(id);
    });

    it('needs a valid admin token for transitions and non-public lists', async () => {
      const hub = await makeHub();
      const id = (await json(await hub.handle(request('POST', '/api/resource', { json: { title: 'Legal aid desk', kind: 'legal' } }))))['id'] as string;
      for (const token of [undefined, 'wrong', `${ADMIN_TOKEN}x`, '']) {
        const options = token === undefined ? {} : { token };
        const approve = await hub.handle(request('POST', `/api/resource/${id}/approve`, options));
        expect(approve.status).toBe(401);
        expect(await json(approve)).toEqual({ error: 'unauthorized' });
        expect((await hub.handle(request('GET', '/api/resource?status=pending', options))).status).toBe(401);
      }
      expect(await json(await hub.handle(request('GET', `/api/resource/${id}`, { token: ADMIN_TOKEN })))).toMatchObject({ status: 'pending' });
    });

    it('answers 404 for unknown ids and unknown actions', async () => {
      const hub = await makeHub();
      const unknown = '6f1c2b9e-0000-4000-8000-000000000000';
      const read = await hub.handle(request('GET', `/api/resource/${unknown}`));
      expect(read.status).toBe(404);
      expect(await json(read)).toEqual({ error: 'not_found' });
      expect((await hub.handle(request('POST', `/api/resource/${unknown}/approve`, { token: ADMIN_TOKEN }))).status).toBe(404);
      expect((await hub.handle(request('POST', `/api/resource/${unknown}/publish`, { token: ADMIN_TOKEN }))).status).toBe(404);
      expect((await hub.handle(request('GET', '/api/unknown'))).status).toBe(404);
    });

    it('searches every word in title or description and filters by kind, newest first', async () => {
      const hub = await makeHub();
      const submit = async (payload: Record<string, unknown>): Promise<string> => {
        const id = (await json(await hub.handle(request('POST', '/api/resource', { json: payload }))))['id'] as string;
        await hub.handle(request('POST', `/api/resource/${id}/approve`, { token: ADMIN_TOKEN }));
        return id;
      };
      const housing = await submit({ title: 'Shelter beds case42', kind: 'housing', description: 'Emergency youth housing' });
      const financial = await submit({ title: 'Name change fund case42', kind: 'financial', description: 'Grants for court fees' });
      expect(ids(await json(await hub.handle(request('GET', '/api/resource?q=YOUTH%20case42'))))).toEqual([housing]);
      expect(ids(await json(await hub.handle(request('GET', '/api/resource?kind=financial&q=case42'))))).toEqual([financial]);
      const all = await json(await hub.handle(request('GET', '/api/resource?q=case42')));
      expect(ids(all)).toEqual([financial, housing]);
      expect(all['total']).toBe(2);
    });

    it('refuses DELETE with 405 and an Allow header, keeping the record', async () => {
      const hub = await makeHub();
      const id = (await json(await hub.handle(request('POST', '/api/resource', { json: { title: 'Pride picnic', kind: 'event' } }))))['id'] as string;
      const response = await hub.handle(request('DELETE', `/api/resource/${id}`, { token: ADMIN_TOKEN }));
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET');
      expect((await hub.handle(request('GET', `/api/resource/${id}`, { token: ADMIN_TOKEN }))).status).toBe(200);
      expect((await hub.handle(request('PUT', '/api/resource'))).status).toBe(405);
    });
  });
}

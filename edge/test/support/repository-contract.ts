import { describe, expect, it } from 'vitest';
import { AggregateRecord, ListQuery, type AggregateRepository } from '../../src/index.js';

const at = (iso: string): Date => new Date(iso);

function record(id: string, status: string, body: Record<string, unknown>, now = at('2026-12-01T00:00:00.000Z')): AggregateRecord {
  return AggregateRecord.create({ id, aggregate: 'resource', status, body, schemaVersion: 'v1.0.0', now });
}

const search = (body: Record<string, unknown>): string => [body['title'], body['description']].filter(Boolean).join('\n').toLowerCase();

/**
 * Behaviour every {@link AggregateRepository} adapter must share. Run by the
 * in-memory unit tests and the D1 integration tests, so both adapters stay
 * interchangeable (a consumer-driven contract on the port).
 */
export function describeRepositoryContract(name: string, makeRepository: () => Promise<AggregateRepository> | AggregateRepository): void {
  describe(`${name} satisfies the AggregateRepository contract`, () => {
    it('stores a record and finds it by id with every field intact', async () => {
      const repository = await makeRepository();
      const original = record('a1', 'pending', { title: 'Clinic', kind: 'medical', location: 'Albany, NY' });
      await repository.insert(original, search(original.body));
      const found = await repository.findById('a1');
      expect(found?.toJSON()).toEqual(original.toJSON());
      expect(found?.version).toBe(1);
      expect(found?.schemaVersion).toBe('v1.0.0');
    });

    it('returns undefined for an unknown id', async () => {
      const repository = await makeRepository();
      expect(await repository.findById('missing')).toBeUndefined();
    });

    it('lists one status, newest insert first even when timestamps tie, with a total', async () => {
      const repository = await makeRepository();
      for (const [id, status] of [
        ['s1', 'approved'],
        ['s2', 'pending'],
        ['s3', 'approved'],
        ['s4', 'approved'],
      ] as const) {
        const item = record(id, status, { title: `Item ${id}`, kind: 'event' });
        await repository.insert(item, search(item.body));
      }
      const page = await repository.list(new ListQuery({ status: 'approved' }));
      expect(page.items.map((item) => item.id)).toEqual(['s4', 's3', 's1']);
      expect(page.total).toBe(3);
    });

    it('filters on body fields and requires every word, ignoring case', async () => {
      const repository = await makeRepository();
      const items = [
        record('f1', 'approved', { title: 'Shelter beds', kind: 'housing', description: 'Emergency YOUTH housing' }),
        record('f2', 'approved', { title: 'Name change fund', kind: 'financial', description: 'Grants for court fees' }),
        record('f3', 'approved', { title: 'Youth drop-in', kind: 'community' }),
      ];
      for (const item of items) await repository.insert(item, search(item.body));
      const byWords = await repository.list(new ListQuery({ status: 'approved', words: ['youth', 'shelter'] }));
      expect(byWords.items.map((item) => item.id)).toEqual(['f1']);
      const byKind = await repository.list(new ListQuery({ status: 'approved', filters: new Map([['kind', 'financial']]) }));
      expect(byKind.items.map((item) => item.id)).toEqual(['f2']);
      const substring = await repository.list(new ListQuery({ status: 'approved', words: ['outh'] }));
      expect(substring.items.map((item) => item.id).sort()).toEqual(['f1', 'f3']);
    });

    it('treats search words as text, not as SQL or LIKE patterns', async () => {
      const repository = await makeRepository();
      const item = record('w1', 'approved', { title: 'Plain title', kind: 'event' });
      await repository.insert(item, search(item.body));
      for (const word of ['%', '_', "' or 1=1 --", '"']) {
        const page = await repository.list(new ListQuery({ status: 'approved', words: [word] }));
        expect(page.items, word).toHaveLength(0);
      }
    });

    it('pages with limit and offset while total counts every match', async () => {
      const repository = await makeRepository();
      for (let index = 1; index <= 5; index += 1) {
        const item = record(`p${index}`, 'approved', { title: `Page ${index}`, kind: 'event' });
        await repository.insert(item, search(item.body));
      }
      const page = await repository.list(new ListQuery({ status: 'approved', limit: 2, offset: 1 }));
      expect(page.items.map((item) => item.id)).toEqual(['p4', 'p3']);
      expect(page.total).toBe(5);
    });

    it('replaces a record only when the expected version matches', async () => {
      const repository = await makeRepository();
      const original = record('r1', 'pending', { title: 'Legal aid', kind: 'legal' });
      await repository.insert(original, search(original.body));
      const approved = original.withStatus('approved', at('2026-12-02T00:00:00.000Z'));
      expect(await repository.replace(approved, search(approved.body), 1)).toBe(true);
      const stale = original.withStatus('rejected', at('2026-12-03T00:00:00.000Z'));
      expect(await repository.replace(stale, search(stale.body), 1)).toBe(false);
      const stored = await repository.findById('r1');
      expect(stored?.status).toBe('approved');
      expect(stored?.version).toBe(2);
      expect(stored?.updatedAt.toISOString()).toBe('2026-12-02T00:00:00.000Z');
      expect(stored?.createdAt.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    });

    it('reports a missing record on replace as not replaced', async () => {
      const repository = await makeRepository();
      const ghost = record('ghost', 'approved', { title: 'Ghost', kind: 'event' });
      expect(await repository.replace(ghost, '', 1)).toBe(false);
    });
  });
}

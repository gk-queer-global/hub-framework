import { describe, expect, it } from 'vitest';
import { AggregateRecord } from '../../src/index.js';

const created = AggregateRecord.create({
  id: 'id-1',
  aggregate: 'resource',
  status: 'pending',
  body: { title: 'Clinic', kind: 'medical' },
  schemaVersion: 'v1.0.0',
  now: new Date('2026-12-01T10:00:00.000Z'),
});

describe('AggregateRecord', () => {
  it('serializes to the contract shape with RFC 3339 UTC timestamps', () => {
    expect(created.toJSON()).toEqual({
      title: 'Clinic',
      kind: 'medical',
      id: 'id-1',
      status: 'pending',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('server fields win over body fields of the same name', () => {
    const odd = new AggregateRecord({ ...created, createdAt: created.createdAt, updatedAt: created.updatedAt, body: { id: 'forged', status: 'approved' } });
    expect(odd.toJSON()).toMatchObject({ id: 'id-1', status: 'pending' });
  });

  it('changes status into a new record with a new version and updatedAt', () => {
    const approved = created.withStatus('approved', new Date('2026-12-02T10:00:00.000Z'));
    expect(approved).not.toBe(created);
    expect(approved.status).toBe('approved');
    expect(approved.version).toBe(2);
    expect(approved.createdAt.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(approved.updatedAt.toISOString()).toBe('2026-12-02T10:00:00.000Z');
    expect(created.status).toBe('pending');
  });

  it('is immutable, including its body and dates', () => {
    expect(Object.isFrozen(created)).toBe(true);
    expect(Object.isFrozen(created.body)).toBe(true);
    created.createdAt.setFullYear(1999);
    expect(created.toJSON()['createdAt']).toBe('2026-12-01T10:00:00.000Z');
  });
});

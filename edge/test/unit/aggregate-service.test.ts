import { describe, expect, it } from 'vitest';
import {
  AggregateDefinition,
  AggregateService,
  ConcurrentModificationError,
  InvalidTransitionError,
  ListQuery,
  MemoryAggregateRepository,
  NotFoundError,
  Principal,
  UnauthorizedError,
  ValidationError,
  type AggregateRecord,
} from '../../src/index.js';
import { FixedClock, RESOURCE_DESCRIPTOR, SequentialIds, resourceSchemas } from '../support/fixtures.js';

const admin = Principal.admin();
const anonymous = Principal.anonymous();

function makeService(repository = new MemoryAggregateRepository(), clock = new FixedClock()): AggregateService {
  return new AggregateService(AggregateDefinition.create(RESOURCE_DESCRIPTOR, resourceSchemas()), repository, clock, new SequentialIds());
}

describe('AggregateService', () => {
  it('submits valid input as pending with server-made id and timestamps', async () => {
    const record = await makeService().submit({ title: 'Clinic', kind: 'medical' });
    expect(record.toJSON()).toEqual({
      title: 'Clinic',
      kind: 'medical',
      id: '00000000-0000-4000-8000-000000000001',
      status: 'pending',
      createdAt: '2026-12-01T12:00:00.000Z',
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
  });

  it('refuses invalid input with every issue', async () => {
    const error = await makeService()
      .submit({ title: 'ab', kind: 'nope', status: 'approved' })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues.map((issue) => issue.path).sort()).toEqual(['/kind', '/status', '/title']);
  });

  it('hides non-public records from anonymous readers only', async () => {
    const service = makeService();
    const { id } = await service.submit({ title: 'Clinic', kind: 'medical' });
    await expect(service.get(id, anonymous)).rejects.toBeInstanceOf(NotFoundError);
    expect((await service.get(id, admin)).id).toBe(id);
    await expect(service.get('missing', admin)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lists public states for anyone and other states for admins only', async () => {
    const service = makeService();
    await service.submit({ title: 'Clinic', kind: 'medical' });
    expect((await service.list(new ListQuery({ status: 'approved' }), anonymous)).total).toBe(0);
    await expect(service.list(new ListQuery({ status: 'pending' }), anonymous)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(service.list(new ListQuery({ status: 'nonsense' }), anonymous)).rejects.toBeInstanceOf(UnauthorizedError);
    expect((await service.list(new ListQuery({ status: 'pending' }), admin)).total).toBe(1);
    await expect(service.list(new ListQuery({ status: 'nonsense' }), admin)).rejects.toBeInstanceOf(ValidationError);
  });

  it('runs transitions for admins, stamping updatedAt', async () => {
    const clock = new FixedClock();
    const service = makeService(new MemoryAggregateRepository(), clock);
    const { id } = await service.submit({ title: 'Clinic', kind: 'medical' });
    clock.advance(60_000);
    const approved = await service.transition(id, 'approve', admin);
    expect(approved.status).toBe('approved');
    expect(approved.updatedAt.toISOString()).toBe('2026-12-01T12:01:00.000Z');
    expect(approved.createdAt.toISOString()).toBe('2026-12-01T12:00:00.000Z');
    await expect(service.transition(id, 'reject', admin)).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it('checks authorization before existence, and existence before state', async () => {
    const service = makeService();
    await expect(service.transition('missing', 'approve', anonymous)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(service.transition('missing', 'approve', admin)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.transition('missing', 'publish', admin)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('retries a transition that lost an optimistic-lock race, then gives up', async () => {
    class RacingRepository extends MemoryAggregateRepository {
      losses = 0;
      constructor(private readonly losing: number) {
        super();
      }
      override async replace(record: AggregateRecord, searchText: string, expectedVersion: number): Promise<boolean> {
        if (this.losses < this.losing) {
          this.losses += 1;
          return false;
        }
        return super.replace(record, searchText, expectedVersion);
      }
    }
    const flaky = new RacingRepository(2);
    const recovered = makeService(flaky);
    const first = await recovered.submit({ title: 'Clinic', kind: 'medical' });
    expect((await recovered.transition(first.id, 'approve', admin)).status).toBe('approved');
    expect(flaky.losses).toBe(2);

    const hopeless = makeService(new RacingRepository(99));
    const second = await hopeless.submit({ title: 'Clinic', kind: 'medical' });
    await expect(hopeless.transition(second.id, 'approve', admin)).rejects.toBeInstanceOf(ConcurrentModificationError);
  });
});

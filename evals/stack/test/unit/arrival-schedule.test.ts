import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ArrivalSchedule } from '../../src/adapters/arrival-schedule.ts';

describe('ArrivalSchedule', () => {
  it('spaces requests evenly: 100 req/s is one every 10 ms', () => {
    const schedule = new ArrivalSchedule(100, 2);
    assert.equal(schedule.intervalMs, 10);
    assert.equal(schedule.total, 200);
    assert.deepEqual(schedule.dueUntil(25).map((d) => d.offsetMs), [0, 10, 20]);
  });

  it('hands out every overdue request after a late tick, with its intended time', () => {
    const schedule = new ArrivalSchedule(1000, 1);
    schedule.dueUntil(0);
    const late = schedule.dueUntil(5);
    assert.deepEqual(late.map((d) => d.index), [1, 2, 3, 4, 5]);
    assert.equal(late[4]!.offsetMs, 5);
  });

  it('never repeats a request and ends after rate x duration', () => {
    const schedule = new ArrivalSchedule(10, 1);
    const all = [...schedule.dueUntil(500), ...schedule.dueUntil(500), ...schedule.dueUntil(10_000)];
    assert.equal(all.length, 10);
    assert.equal(new Set(all.map((d) => d.index)).size, 10);
    assert.equal(schedule.isExhausted, true);
  });

  it('rejects a zero or negative rate', () => {
    assert.throws(() => new ArrivalSchedule(0, 1), RangeError);
    assert.throws(() => new ArrivalSchedule(10, -1), RangeError);
  });
});

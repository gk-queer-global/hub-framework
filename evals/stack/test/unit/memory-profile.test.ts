import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryProfile } from '../../src/measurements/memory-profile.ts';

const MIB = 1024 * 1024;
const p = (comm: string, rssMiB: number, cpuSeconds = 0) => ({ pid: 1, parentPid: 0, comm, rssBytes: rssMiB * MIB, cpuSeconds });

describe('MemoryProfile', () => {
  const profile = new MemoryProfile([{ label: 'worker', comm: 'workerd' }, { label: 'cli', comm: 'node' }]);
  profile.add('idle', 0, [p('workerd', 100), p('workerd', 50), p('node', 200)]);
  profile.add('load', 1000, [p('workerd', 160, 1), p('node', 200, 10)]);
  profile.add('load', 2000, [p('workerd', 200, 2), p('node', 210, 10.5), p('esbuild', 5)]);
  profile.add('load', 3000, [p('workerd', 180, 3), p('node', 205, 11)]);

  it('sums processes of one role (two workerd processes are one role)', () => {
    assert.equal(profile.idle('worker'), 150 * MIB);
  });

  it('peak is the highest sample; steady is the median of the second half of the load window', () => {
    assert.equal(profile.peak('worker'), 200 * MIB);
    assert.equal(profile.steady('worker'), 190 * MIB);
  });

  it('lists declared roles first and puts unmatched processes under "other"', () => {
    assert.deepEqual(profile.roles(), ['worker', 'cli', 'other']);
    assert.equal(profile.peak('other'), 5 * MIB);
  });

  it('totals across roles', () => {
    assert.equal(profile.idle('total'), 350 * MIB);
  });

  it('turns CPU seconds over the load window into cores', () => {
    assert.equal(profile.cpuCores('worker'), 1);
    assert.equal(profile.cpuCores('cli'), 0.5);
  });

  it('returns null without samples', () => {
    const empty = new MemoryProfile([]);
    assert.equal(empty.steady('total'), null);
    assert.equal(empty.cpuCores('total'), null);
  });
});

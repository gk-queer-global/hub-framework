import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LatencyRecorder } from '../../src/domain/latency.ts';

const close = (actual: number, expected: number, relative = 0.002) =>
  assert.ok(Math.abs(actual - expected) <= expected * relative, `${actual} is not within ${relative * 100}% of ${expected}`);

describe('LatencyRecorder', () => {
  it('reports percentiles of 1..1000 ms within HDR precision (3 significant digits)', () => {
    const recorder = new LatencyRecorder();
    for (let ms = 1; ms <= 1000; ms += 1) recorder.record(ms);
    const s = recorder.summary();
    assert.equal(s.count, 1000);
    close(s.p50, 500);
    close(s.p95, 950);
    close(s.p99, 990);
    close(s.max, 1000);
    close(s.mean, 500.5, 0.01);
  });

  it('keeps sub-millisecond precision', () => {
    const recorder = new LatencyRecorder();
    recorder.record(0.25);
    close(recorder.summary().p50, 0.25, 0.01);
  });

  it('returns zeros when nothing was recorded', () => {
    assert.deepEqual(new LatencyRecorder().summary(), { count: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 });
  });

  it('rejects negative and non-finite latencies', () => {
    assert.throws(() => new LatencyRecorder().record(-1), RangeError);
    assert.throws(() => new LatencyRecorder().record(Number.POSITIVE_INFINITY), RangeError);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Sample } from '../../src/domain/sample.ts';

describe('Sample', () => {
  it('takes the middle value as the median of an odd count', () => {
    assert.equal(Sample.of(5, 1, 3).median, 3);
  });

  it('averages the two middle values for an even count', () => {
    assert.equal(Sample.of(4, 1, 3, 2).median, 2.5);
  });

  it('reports min, max, range and relative range', () => {
    const s = Sample.of(10, 12, 8);
    assert.equal(s.min, 8);
    assert.equal(s.max, 12);
    assert.equal(s.range, 4);
    assert.equal(s.relativeRange, 0.4);
  });

  it('uses nearest-rank quantiles, so p90 of 10 values is the 9th smallest', () => {
    const s = new Sample([10, 1, 9, 2, 8, 3, 7, 4, 6, 5]);
    assert.equal(s.quantile(0.9), 9);
    assert.equal(s.quantile(0.5), 5);
    assert.equal(s.quantile(1), 10);
    assert.equal(s.quantile(0), 1);
  });

  it('p90 of a single value is that value', () => {
    assert.equal(Sample.of(7).quantile(0.9), 7);
  });

  it('rejects empty statistics, bad quantiles and non-finite values', () => {
    assert.throws(() => new Sample([]).median, /empty/);
    assert.throws(() => Sample.of(1).quantile(1.5), RangeError);
    assert.throws(() => Sample.of(Number.NaN), RangeError);
  });

  it('summarises to plain data and does not share the caller\'s array', () => {
    const values = [3, 1, 2];
    const s = new Sample(values);
    values.push(100);
    assert.deepEqual(s.summary(), { n: 3, median: 2, min: 1, max: 3, p90: 3, values: [3, 1, 2] });
  });

  it('relative range is 0 when the median is 0', () => {
    assert.equal(Sample.of(0, 0, 0).relativeRange, 0);
  });
});

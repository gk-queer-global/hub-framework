import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FixtureSpec, RESOURCE_KINDS } from '../../src/fixture/fixture.ts';
import { SeededRandom } from '../../src/fixture/seeded-random.ts';

describe('SeededRandom', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = new SeededRandom(42);
    const b = new SeededRandom(42);
    assert.deepEqual([a.next(), a.next(), a.next()], [b.next(), b.next(), b.next()]);
    assert.notEqual(new SeededRandom(43).next(), new SeededRandom(42).next());
  });
});

describe('FixtureSpec', () => {
  const spec = new FixtureSpec({ approved: 50, pending: 5, seed: 1, searchEvery: 10 });

  it('builds identical submissions for the same seed (both stacks get the same data)', () => {
    assert.deepEqual(spec.submissions(), new FixtureSpec(spec.toJSON()).submissions());
  });

  it('builds the requested counts of valid submissions', () => {
    const { approved, pending } = spec.submissions();
    assert.equal(approved.length, 50);
    assert.equal(pending.length, 5);
    for (const s of [...approved, ...pending]) {
      assert.ok(s.title.length >= 3 && s.title.length <= 200);
      assert.ok((RESOURCE_KINDS as readonly string[]).includes(s.kind));
      assert.match(s.link, /^https:\/\//);
    }
  });

  it('puts both search words in exactly the expected approved records and in no pending one', () => {
    const { approved, pending } = spec.submissions();
    const matches = (s: { title: string; description: string }) => ['sliding', 'scale'].every((w) => `${s.title} ${s.description}`.toLowerCase().includes(w));
    assert.equal(approved.filter(matches).length, spec.expectedSearchMatches);
    assert.equal(spec.expectedSearchMatches, 5);
    assert.equal(pending.filter(matches).length, 0);
  });

  it('rejects negative or fractional counts', () => {
    assert.throws(() => new FixtureSpec({ approved: -1, pending: 0, seed: 1, searchEvery: 1 }), RangeError);
    assert.throws(() => new FixtureSpec({ approved: 1.5, pending: 0, seed: 1, searchEvery: 1 }), RangeError);
    assert.throws(() => new FixtureSpec({ approved: 1, pending: 0, seed: 1, searchEvery: 0 }), RangeError);
  });
});

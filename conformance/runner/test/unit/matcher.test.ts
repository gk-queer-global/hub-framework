import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SubsetMatcher } from '../../src/matcher.ts';

const matcher = new SubsetMatcher();

describe('SubsetMatcher', () => {
  it('ignores keys the expectation does not mention', () => {
    assert.deepEqual(matcher.match({ a: 1 }, { a: 1, b: 2 }), []);
  });

  it('reports a wrong scalar with its path', () => {
    const [mismatch] = matcher.match({ a: { b: 'x' } }, { a: { b: 'y' } });
    assert.equal(mismatch?.path, '$.a.b');
  });

  it('checks $type, $regex and several matchers in one object', () => {
    assert.deepEqual(matcher.match({ $type: 'string', $regex: '^ab' }, 'abc'), []);
    assert.equal(matcher.match({ $type: 'string', $regex: '^zz' }, 'abc').length, 1);
    assert.equal(matcher.match({ $type: 'number' }, 'abc').length, 1);
    assert.deepEqual(matcher.match({ $type: 'null' }, null), []);
    assert.deepEqual(matcher.match({ $type: 'array' }, []), []);
  });

  it('checks $length and $minLength', () => {
    assert.deepEqual(matcher.match({ $length: 2 }, [1, 2]), []);
    assert.equal(matcher.match({ $length: 2 }, [1]).length, 1);
    assert.deepEqual(matcher.match({ $minLength: 1 }, ['x']), []);
    assert.equal(matcher.match({ $minLength: 1 }, []).length, 1);
  });

  it('checks $contains and $notContains with subset elements', () => {
    const items = [{ id: 'a', kind: 'x' }, { id: 'b' }];
    assert.deepEqual(matcher.match({ $contains: { id: 'a' } }, items), []);
    assert.equal(matcher.match({ $contains: { id: 'c' } }, items).length, 1);
    assert.deepEqual(matcher.match({ $notContains: { id: 'c' } }, items), []);
    assert.equal(matcher.match({ $notContains: { id: 'b' } }, items).length, 1);
    assert.equal(matcher.match({ $contains: { id: 'a' } }, 'not array').length, 1);
  });

  it('reports unknown matchers instead of passing silently', () => {
    assert.match(matcher.match({ $nope: 1 }, 1)[0]?.message ?? '', /unknown matcher/);
  });

  it('compares arrays element by element', () => {
    assert.deepEqual(matcher.match([1, { a: 2 }], [1, { a: 2, b: 3 }]), []);
    assert.equal(matcher.match([1, 2], [1]).length, 1);
  });
});

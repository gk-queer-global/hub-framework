import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DotPath } from '../../src/json-path.ts';

describe('DotPath', () => {
  it('reads object keys and array indexes', () => {
    assert.equal(new DotPath('items.1.id').read({ items: [{ id: 'a' }, { id: 'b' }] }), 'b');
  });
  it('returns undefined for a missing path', () => {
    assert.equal(new DotPath('a.b').read({ a: 1 }), undefined);
  });
  it('rejects an empty path', () => {
    assert.throws(() => new DotPath(' '));
  });
});

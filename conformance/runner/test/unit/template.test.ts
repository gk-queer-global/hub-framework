import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TemplateResolver } from '../../src/template.ts';

describe('TemplateResolver', () => {
  it('prefers saved values over the environment', () => {
    const resolver = new TemplateResolver({ id: 'env' });
    resolver.save('id', 'saved');
    assert.equal(resolver.resolveString('/x/${id}'), '/x/saved');
  });

  it('resolves nested objects and arrays', () => {
    const resolver = new TemplateResolver({ RUN_ID: 'r1' });
    assert.deepEqual(resolver.resolve({ a: ['t ${RUN_ID}'], b: 2 }), { a: ['t r1'], b: 2 });
  });

  it('fails loudly on an unknown placeholder', () => {
    assert.throws(() => new TemplateResolver({}).resolveString('${missing}'), /no value/);
  });

  it('refuses to save a missing value', () => {
    assert.throws(() => new TemplateResolver({}).save('id', undefined), /no value at that path/);
  });
});

import { describe, expect, it } from 'vitest';
import { CfWorkerSchemaValidator, ConfigurationError, SchemaRegistry, CfWorkerSchemaValidatorFactory } from '../../src/index.js';
import { RESOURCE_SCHEMA } from '../support/fixtures.js';

const validator = new CfWorkerSchemaValidator(RESOURCE_SCHEMA);

const issuesOf = (document: unknown) => {
  const result = validator.validate(document);
  return result.valid ? [] : result.issues;
};

describe('CfWorkerSchemaValidator with the Resource schema', () => {
  it('accepts a complete valid submission and a minimal one', () => {
    expect(validator.validate({ title: 'Clinic', kind: 'medical', location: 'Albany', link: 'https://example.org/x', description: 'Walk-in' }).valid).toBe(true);
    expect(validator.validate({ title: 'Abc', kind: 'event' }).valid).toBe(true);
  });

  it('names each missing required field', () => {
    expect(issuesOf({})).toEqual([
      { path: '/title', keyword: 'required', message: '"title" is required.' },
      { path: '/kind', keyword: 'required', message: '"kind" is required.' },
    ]);
  });

  it('explains length, enum and pattern failures with the schema limits', () => {
    expect(issuesOf({ title: 'ab', kind: 'medical' })).toEqual([{ path: '/title', keyword: 'minLength', message: '"title" must be at least 3 characters long.' }]);
    expect(issuesOf({ title: 'abc', kind: 'spaceship' })[0]).toMatchObject({ path: '/kind', keyword: 'enum' });
    expect(issuesOf({ title: 'abc', kind: 'event', link: 'http://example.org' })[0]).toMatchObject({ path: '/link', keyword: 'pattern' });
    expect(issuesOf({ title: 'x'.repeat(201), kind: 'event' })[0]?.message).toContain('at most 200');
  });

  it('names fields a member may not set, without duplicate entries', () => {
    expect(issuesOf({ title: 'abc', kind: 'event', status: 'approved', id: 'x' })).toEqual([
      { path: '/status', keyword: 'additionalProperties', message: '"status" is not an allowed field.' },
      { path: '/id', keyword: 'additionalProperties', message: '"id" is not an allowed field.' },
    ]);
  });

  it('refuses documents that are not objects', () => {
    for (const value of [null, 'text', 42, [1]]) expect(issuesOf(value)[0]).toMatchObject({ path: '', keyword: 'type' });
  });
});

describe('SchemaRegistry', () => {
  it('resolves schemas by name and version and refuses duplicates and unknowns', () => {
    const registry = new SchemaRegistry(new CfWorkerSchemaValidatorFactory()).register('Resource', 'v1', RESOURCE_SCHEMA);
    expect(registry.has('Resource', 'v1')).toBe(true);
    expect(registry.validator('Resource', 'v1').validate({ title: 'Abc', kind: 'event' }).valid).toBe(true);
    expect(() => registry.register('Resource', 'v1', RESOURCE_SCHEMA)).toThrow(ConfigurationError);
    expect(() => registry.schema('Resource', 'v2')).toThrow(/not registered/u);
  });
});

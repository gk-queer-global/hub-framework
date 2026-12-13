import { describe, expect, it } from 'vitest';
import { AggregateDefinition, ListQuery, QueryParser, ValidationError } from '../../src/index.js';
import { RESOURCE_DESCRIPTOR, resourceSchemas } from '../support/fixtures.js';

const parser = new QueryParser(AggregateDefinition.create(RESOURCE_DESCRIPTOR, resourceSchemas()));
const parse = (query: string): ListQuery => parser.parse(new URLSearchParams(query));

describe('QueryParser', () => {
  it('defaults to the first public state, no filters, no words and the default window', () => {
    const query = parse('');
    expect(query.status).toBe('approved');
    expect([...query.filters]).toEqual([]);
    expect(query.words).toEqual([]);
    expect(query.limit).toBe(ListQuery.DEFAULT_LIMIT);
    expect(query.offset).toBe(0);
  });

  it('splits q into unique lower-case words', () => {
    expect(parse('q=YOUTH%20%20shelter%20youth').words).toEqual(['youth', 'shelter']);
  });

  it('reads declared filter fields only and passes status through unchecked', () => {
    const query = parse('kind=financial&location=Albany&status=pending');
    expect([...query.filters]).toEqual([['kind', 'financial']]);
    expect(query.status).toBe('pending');
  });

  it('reads limit and offset and refuses values out of range', () => {
    expect(parse('limit=5&offset=10')).toMatchObject({ limit: 5, offset: 10 });
    for (const bad of ['limit=0', 'limit=101', 'limit=abc', 'offset=-1', 'offset=1.5']) {
      expect(() => parse(bad), bad).toThrow(ValidationError);
    }
  });

  it('refuses very long or very wordy searches', () => {
    expect(() => parse(`q=${'a'.repeat(201)}`)).toThrow(/at most 200/u);
    expect(() => parse(`q=${Array.from({ length: 11 }, (_, index) => `w${index}`).join('+')}`)).toThrow(/at most 10 words/u);
  });
});

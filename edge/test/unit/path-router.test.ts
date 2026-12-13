import { describe, expect, it } from 'vitest';
import { PathRouter } from '../../src/index.js';

const router = new PathRouter();

describe('PathRouter', () => {
  it.each([
    ['/api/resource', { apiName: 'api', serviceName: 'resource', shape: 'collection' }],
    ['/api/resource/', { apiName: 'api', serviceName: 'resource', shape: 'collection' }],
    ['/api/resource/abc', { apiName: 'api', serviceName: 'resource', shape: 'item', id: 'abc' }],
    ['/api/resource/abc/approve', { apiName: 'api', serviceName: 'resource', shape: 'action', id: 'abc', action: 'approve' }],
    ['/api/resource/a%20b', { apiName: 'api', serviceName: 'resource', shape: 'item', id: 'a b' }],
  ])('matches %s', (path, expected) => {
    expect(router.match(path)).toEqual(expected);
  });

  it.each(['/', '/api', '/api//x', '/api/resource/a/b/c', '/api/resource/%E0%A4%A', '//api/resource'])('does not match %s', (path) => {
    expect(router.match(path)).toBeUndefined();
  });
});

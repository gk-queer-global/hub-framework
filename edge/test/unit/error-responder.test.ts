import { describe, expect, it } from 'vitest';
import {
  ConcurrentModificationError,
  ErrorResponder,
  InvalidTransitionError,
  MemoryLogger,
  MethodNotAllowedError,
  NotFoundError,
  PayloadTooLargeError,
  StepFailedError,
  UnauthorizedError,
  ValidationError,
  toJsonResponse,
} from '../../src/index.js';

describe('ErrorResponder', () => {
  const logger = new MemoryLogger();
  const responder = new ErrorResponder(logger);

  it.each([
    [ValidationError.single('/title', 'required', 'missing'), 400, { error: 'validation', details: [{ path: '/title', keyword: 'required', message: 'missing' }] }],
    [new UnauthorizedError(), 401, { error: 'unauthorized' }],
    [new NotFoundError(), 404, { error: 'not_found' }],
    [new MethodNotAllowedError(['GET']), 405, { error: 'method_not_allowed' }],
    [new InvalidTransitionError('approve', 'approved'), 409, { error: 'invalid_transition' }],
    [new ConcurrentModificationError('x'), 409, { error: 'conflict' }],
    [new PayloadTooLargeError(10), 413, { error: 'payload_too_large' }],
    [new StepFailedError('step', new Error('secret detail')), 500, { error: 'step_failed' }],
  ])('maps %s to %i', (error, status, body) => {
    const result = responder.toResult(error);
    expect(result.status).toBe(status);
    expect(result.body).toEqual(body);
  });

  it('adds Allow and WWW-Authenticate headers', () => {
    expect(responder.toResult(new MethodNotAllowedError(['GET', 'POST'])).headers).toEqual({ Allow: 'GET, POST' });
    expect(responder.toResult(new UnauthorizedError()).headers?.['WWW-Authenticate']).toContain('Bearer');
  });

  it('hides unexpected errors behind a bare 500 and logs them', () => {
    const result = responder.toResult(new TypeError('database password is hunter2'), { path: '/x' });
    expect(result).toEqual({ status: 500, body: { error: 'internal' } });
    expect(JSON.stringify(result)).not.toContain('hunter2');
    expect(logger.entries.at(-1)).toMatchObject({ level: 'ERROR', fields: { path: '/x', error: 'TypeError: database password is hunter2' } });
  });

  it('sends JSON with no-store and nosniff headers', async () => {
    const response = toJsonResponse({ status: 418, body: { error: 'teapot' }, headers: { 'X-Extra': '1' } });
    expect(response.status).toBe(418);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('X-Extra')).toBe('1');
    expect(await response.json()).toEqual({ error: 'teapot' });
  });
});

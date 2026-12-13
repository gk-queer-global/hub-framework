import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { HttpClient, HttpRequest, HttpResult } from '../../src/http-client.ts';
import type { ConformanceCase } from '../../src/model.ts';
import { ConformanceRunner } from '../../src/runner.ts';

class ScriptedClient implements HttpClient {
  readonly requests: HttpRequest[] = [];
  readonly #responses: HttpResult[];
  constructor(responses: Partial<HttpResult>[]) {
    this.#responses = responses.map((r) => ({ status: 200, json: undefined, text: '', latencyMs: 1, ...r }));
  }
  async send(request: HttpRequest): Promise<HttpResult> {
    this.requests.push(request);
    const next = this.#responses.shift();
    if (!next) throw new Error('no scripted response left');
    return next;
  }
}

const twoStepCase: ConformanceCase = {
  name: 'c',
  file: 'c.yaml',
  steps: [
    { name: 'create', request: { method: 'POST', path: '/api/r', json: { t: '${RUN_ID}' } }, expect: { status: 201 }, save: { id: 'id' } },
    { name: 'read', request: { method: 'GET', path: '/api/r/${id}', auth: 'admin' }, expect: { status: 200, json: { id: '${id}' } } },
  ],
};

describe('ConformanceRunner', () => {
  it('saves values, adds admin auth and sends JSON', async () => {
    const client = new ScriptedClient([{ status: 201, json: { id: 'abc' } }, { status: 200, json: { id: 'abc' } }]);
    const report = await new ConformanceRunner(client, { baseUrl: 'http://h', adminToken: 'tok', runId: 'r9' }).run([twoStepCase]);
    assert.equal(report.passed, 1);
    assert.equal(client.requests[0]?.body, '{"t":"r9"}');
    assert.equal(client.requests[0]?.headers['Content-Type'], 'application/json');
    assert.equal(client.requests[1]?.url, 'http://h/api/r/abc');
    assert.equal(client.requests[1]?.headers.Authorization, 'Bearer tok');
  });

  it('stops a case at the first failed step', async () => {
    const client = new ScriptedClient([{ status: 500, text: 'boom' }]);
    const report = await new ConformanceRunner(client, { baseUrl: 'http://h', adminToken: 'tok' }).run([twoStepCase]);
    assert.equal(report.failed, 1);
    assert.equal(report.cases[0]?.steps.length, 1);
    assert.match(report.cases[0]?.steps[0]?.mismatches[0]?.message ?? '', /expected 201, got 500: boom/);
  });

  it('turns a network error into a failed step, not a crash', async () => {
    const client: HttpClient = { send: async () => { throw new Error('ECONNREFUSED'); } };
    const report = await new ConformanceRunner(client, { baseUrl: 'http://h', adminToken: 'tok' }).run([twoStepCase]);
    assert.match(report.cases[0]?.steps[0]?.mismatches[0]?.message ?? '', /ECONNREFUSED/);
  });

  it('refuses an empty admin token', () => {
    assert.throws(() => new ConformanceRunner(new ScriptedClient([]), { baseUrl: 'http://h', adminToken: '' }));
  });
});

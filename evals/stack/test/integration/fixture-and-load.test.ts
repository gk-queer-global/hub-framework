import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ReferenceServer } from '../../../../conformance/runner/test/support/reference-server.ts';
import { AutocannonLoadGenerator } from '../../src/adapters/autocannon-load-generator.ts';
import { ConstantRateLoadGenerator } from '../../src/adapters/constant-rate-load-generator.ts';
import { StackConfigLoader } from '../../src/config/stack-config-loader.ts';
import { FixtureLoader } from '../../src/fixture/fixture-loader.ts';
import { FixtureSpec, type LoadedFixture } from '../../src/fixture/fixture.ts';
import { FunctionalParityMeasurement } from '../../src/measurements/functional-parity.ts';
import type { MeasurementContext } from '../../src/measurements/measurement.ts';
import { FixedRequestPlan, RotatingIdPlan, SubmissionPlan } from '../../src/measurements/request-plans.ts';
import { settingsFor } from '../../src/orchestration/settings.ts';

describe('fixture, parity and load generators against the in-memory reference server', () => {
  const server = new ReferenceServer('test-token');
  let baseUrl = '';
  let fixture: LoadedFixture;

  before(async () => {
    baseUrl = await server.start();
    fixture = await new FixtureLoader().load(baseUrl, 'test-token', new FixtureSpec({ approved: 30, pending: 4, seed: 3, searchEvery: 5 }));
  });
  after(() => server.stop());

  it('loads the fixture through the public API and admin approval', async () => {
    assert.equal(fixture.approvedIds.length, 30);
    assert.equal(fixture.pendingIds.length, 4);
    assert.equal(fixture.searchMatches, 6);
    const pending = await fetch(`${baseUrl}/api/resource?status=pending`, { headers: { authorization: 'Bearer test-token' } }).then((r) => r.json()) as { total: number };
    assert.equal(pending.total, 4);
  });

  it('a wrong admin token makes the fixture load fail loudly', async () => {
    await assert.rejects(new FixtureLoader().load(baseUrl, 'wrong', new FixtureSpec({ approved: 1, pending: 0, seed: 1, searchEvery: 1 })), /approve .* returned 401/);
  });

  it('functional parity passes every conformance case', async () => {
    const stack = new StackConfigLoader({}).parse(`id: R\nname: R\nadminToken: test-token\nserver: { run: x, baseUrl: "${baseUrl}" }\n`);
    const outcome = await new FunctionalParityMeasurement().measure(stack, { settings: settingsFor('smoke') } as MeasurementContext);
    const value = (key: string) => outcome.metrics.find((m) => m.key === key)?.value;
    assert.equal(value('passed'), value('total'));
    assert.ok((value('total') as number) >= 9);
  });

  it('fixed-rate generator sends at the requested rate with no errors and measures latency', async () => {
    const result = await new ConstantRateLoadGenerator().run({ baseUrl, plan: new RotatingIdPlan(fixture.approvedIds), connections: 8, durationSeconds: 1, ratePerSecond: 100 });
    assert.equal(result.sent, 100);
    assert.equal(result.completed, 100);
    assert.equal(result.errors, 0);
    assert.ok(result.throughput > 80 && result.throughput < 120, `throughput ${result.throughput}`);
    assert.ok(result.latency.p50 > 0 && result.latency.p99 >= result.latency.p50);
    assert.ok(result.serviceLatency!.p50 <= result.latency.p50 + 1e-9, 'latency from intended time is never below latency from actual send');
  });

  it('fixed-rate generator counts an unexpected status as an error', async () => {
    const plan = new FixedRequestPlan('missing', { method: 'GET', path: '/api/resource/00000000-0000-4000-8000-000000000000' }, 200);
    const result = await new ConstantRateLoadGenerator().run({ baseUrl, plan, connections: 4, durationSeconds: 0.2, ratePerSecond: 50 });
    assert.equal(result.errors, result.completed);
    assert.equal(result.statusCounts['404'], result.completed);
  });

  it('fixed-rate generator counts refused connections as errors', async () => {
    const plan = new FixedRequestPlan('x', { method: 'GET', path: '/health' });
    const result = await new ConstantRateLoadGenerator().run({ baseUrl: 'http://127.0.0.1:1', plan, connections: 2, durationSeconds: 0.1, ratePerSecond: 50 });
    assert.equal(result.completed, 0);
    assert.equal(result.errors, result.sent);
  });

  it('max-throughput generator (autocannon) posts valid writes with no errors', async () => {
    const result = await new AutocannonLoadGenerator().run({ baseUrl, plan: new SubmissionPlan(), connections: 4, durationSeconds: 1 });
    assert.ok(result.completed > 50, `completed ${result.completed}`);
    assert.equal(result.errors, 0);
    assert.equal(result.statusCounts['201'], result.completed);
    assert.ok(result.latency.p95 >= result.latency.p50);
  });
});

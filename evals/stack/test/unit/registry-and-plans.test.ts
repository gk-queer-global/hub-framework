import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultRegistry } from '../../src/catalog.ts';
import { LoadSeries } from '../../src/measurements/load-series.ts';
import { MeasurementRegistry } from '../../src/measurements/measurement-registry.ts';
import { PHASE_ORDER } from '../../src/measurements/measurement.ts';
import { API_ENDPOINTS, RotatingIdPlan, SubmissionPlan } from '../../src/measurements/request-plans.ts';
import type { LoadRunResult } from '../../src/ports/load-generator.ts';

describe('MeasurementRegistry', () => {
  it('holds the nine measurement areas, each in a known phase, ids unique', () => {
    const registry = defaultRegistry();
    assert.deepEqual(registry.ids(), ['size', 'maintenance-surface', 'security', 'cold-start', 'functional-parity', 'resource-use', 'page-route', 'latency-throughput', 'test-suites', 'setup-time']);
    for (const m of registry.all()) assert.ok(PHASE_ORDER.includes(m.phase), m.id);
  });

  it('selects a subset in registration order and rejects unknown ids', () => {
    assert.deepEqual(defaultRegistry().select(['latency-throughput', 'size']).ids(), ['size', 'latency-throughput']);
    assert.throws(() => defaultRegistry().select(['nope']), /unknown measurement nope/);
  });

  it('refuses a duplicate id', () => {
    const registry = new MeasurementRegistry();
    const [first] = defaultRegistry().all();
    registry.register(first!);
    assert.throws(() => registry.register(first!), /already registered/);
  });

  it('every measurement names its method and at least one source', () => {
    for (const m of defaultRegistry().all()) {
      assert.ok(m.method.length > 20, m.id);
      assert.ok(m.sources.length > 0 && m.sources.every((s) => s.url.startsWith('https://')), m.id);
    }
  });
});

describe('request plans', () => {
  const fixture = { approvedIds: ['a', 'b'], pendingIds: [], searchQuery: 'sliding scale', searchMatches: 1, loadMs: 1 };

  it('pins the page size and encodes the search words', () => {
    const [list, search] = API_ENDPOINTS;
    assert.equal(list!.plan(fixture, 50).request(0).path, '/api/resource?limit=50');
    assert.equal(search!.plan(fixture, 50).request(0).path, '/api/resource?q=sliding%20scale&limit=50');
  });

  it('cycles through ids', () => {
    const plan = new RotatingIdPlan(['a', 'b']);
    assert.deepEqual([0, 1, 2].map((i) => plan.request(i).path), ['/api/resource/a', '/api/resource/b', '/api/resource/a']);
    assert.throws(() => new RotatingIdPlan([]), RangeError);
  });

  it('writes valid JSON bodies that expect 201, the same for every run', () => {
    const plan = new SubmissionPlan();
    const body = JSON.parse(plan.request(3).body!) as Record<string, string>;
    assert.equal(plan.expectedStatus, 201);
    assert.deepEqual(Object.keys(body).sort(), ['description', 'kind', 'link', 'location', 'title']);
    assert.equal(new SubmissionPlan().request(3).body, plan.request(3).body);
  });

  it('runs writes last so they do not change the data reads see', () => {
    assert.equal(API_ENDPOINTS.at(-1)!.kind, 'write');
  });
});

describe('LoadSeries.metricsFor', () => {
  const run = (rps: number, p99: number, errors = 0): LoadRunResult => ({
    generator: 'g', durationSeconds: 1, sent: rps, completed: rps, throughput: rps, errors, statusCounts: {},
    latency: { count: rps, p50: 1, p95: 2, p99, max: p99 * 2, mean: 1 },
  });

  it('reports medians with spread and sums errors over the repetitions', () => {
    const metrics = LoadSeries.metricsFor([run(100, 5), run(120, 9, 1), run(110, 7, 2)], 'list.fixed-rate', 'List');
    const byKey = new Map(metrics.map((m) => [m.key, m]));
    assert.equal(byKey.get('list.fixed-rate.rps')!.value, 110);
    assert.deepEqual([byKey.get('list.fixed-rate.p99')!.sample!.min, byKey.get('list.fixed-rate.p99')!.sample!.max], [5, 9]);
    assert.equal(byKey.get('list.fixed-rate.errors')!.value, 3);
  });
});

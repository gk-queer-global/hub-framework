import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Metrics } from '../../src/domain/metric-factory.ts';
import { StackOutcomes } from '../../src/domain/results.ts';
import { StackConfigLoader } from '../../src/config/stack-config-loader.ts';
import type { StackUnderTest } from '../../src/domain/stack.ts';
import { FixtureLoader } from '../../src/fixture/fixture-loader.ts';
import type { Measurement, MeasurementContext, Phase } from '../../src/measurements/measurement.ts';
import { MeasurementRegistry } from '../../src/measurements/measurement-registry.ts';
import { EvaluationRun } from '../../src/orchestration/evaluation-run.ts';
import { settingsFor } from '../../src/orchestration/settings.ts';
import type { LoadGenerator } from '../../src/ports/load-generator.ts';
import { FakeCommandRunner, FakeSupervisor } from '../support/fakes.ts';

const stack = (id: string, build = 'make') => new StackConfigLoader({}).parse(`
id: ${id}
name: Stack ${id}
adminToken: t
server: { run: "exec s", baseUrl: "http://127.0.0.1:1" }
build: [{ run: "${build}" }]
reset: [{ run: "reset-${id}" }]
`);

const environment = { cpuModel: 'x', cpuCount: 1, memoryGiB: 1, os: 'test', versions: {} };
const noLoad = { name: 'none', model: 'max-throughput' } as unknown as LoadGenerator;
const fakeFixture = { approvedIds: ['1'], pendingIds: [], searchQuery: 'q', searchMatches: 1, loadMs: 0 };
class FakeFixtureLoader extends FixtureLoader {
  override async load() { return fakeFixture; }
}

class Probe implements Measurement {
  readonly title: string;
  readonly method = 'probe';
  readonly sources = [];
  readonly notes = [];
  readonly id: string;
  readonly phase: Phase;
  readonly #log: string[];
  readonly #fail: boolean;

  constructor(id: string, phase: Phase, log: string[], fail = false) {
    this.id = id;
    this.title = id;
    this.phase = phase;
    this.#log = log;
    this.#fail = fail;
  }

  async measure(s: StackUnderTest, context: MeasurementContext) {
    this.#log.push(`${this.id}:${s.id}${context.live ? ':live' : ''}`);
    if (this.#fail) throw new Error('measurement broke');
    return StackOutcomes.ok([Metrics.value('m', 'M', '', 1)]);
  }
}

const run = (stacks: StackUnderTest[], probes: Measurement[], commands = new FakeCommandRunner(), supervisor = new FakeSupervisor()) => {
  const registry = new MeasurementRegistry();
  probes.forEach((p) => registry.register(p));
  return new EvaluationRun(stacks, registry, settingsFor('smoke'), {
    commands, supervisor, sampler: { tree: async () => [] }, loadGenerators: { 'max-throughput': noLoad, 'fixed-rate': noLoad }, fixtureLoader: new FakeFixtureLoader(),
  }).run({ workDir: '/tmp/stack-eval-unit', environment });
};

describe('EvaluationRun', () => {
  it('builds, then runs phases in order: static and cold per measurement, live per stack with one server each', async () => {
    const log: string[] = [];
    const commands = new FakeCommandRunner();
    const supervisor = new FakeSupervisor();
    const result = await run([stack('A'), stack('B')], [
      new Probe('iso', 'isolated', log), new Probe('live1', 'live', log), new Probe('live2', 'live', log), new Probe('static', 'static', log), new Probe('cold', 'cold', log),
    ], commands, supervisor);
    assert.deepEqual(log, ['static:A', 'static:B', 'cold:A', 'cold:B', 'live1:A:live', 'live2:A:live', 'live1:B:live', 'live2:B:live', 'iso:A', 'iso:B']);
    assert.deepEqual(commands.calls.map((c) => c.run), ['make', 'make', 'reset-A', 'reset-B']);
    assert.equal(supervisor.started.length, 2);
    assert.equal(supervisor.stopped, 2);
    assert.deepEqual(result.measurements.map((m) => m.id), ['iso', 'live1', 'live2', 'static', 'cold']);
  });

  it('marks every measurement failed for a stack whose build fails, and still measures the others', async () => {
    const log: string[] = [];
    const commands = new FakeCommandRunner().answer((c) => (c.run === 'broken' ? { exitCode: 2, stderr: 'compile error' } : undefined));
    const result = await run([stack('A', 'broken'), stack('B')], [new Probe('static', 'static', log), new Probe('live', 'live', log)], commands);
    assert.deepEqual(log, ['static:B', 'live:B:live']);
    const staticA = result.measurements.find((m) => m.id === 'static')!.stacks.A!;
    assert.equal(staticA.status, 'failed');
    assert.match(staticA.reason!, /build failed: [\s\S]*compile error/);
  });

  it('records a throwing measurement as failed without stopping the run', async () => {
    const log: string[] = [];
    const result = await run([stack('A')], [new Probe('bad', 'static', log, true), new Probe('good', 'static', log)]);
    assert.equal(result.measurements[0]!.stacks.A!.status, 'failed');
    assert.equal(result.measurements[0]!.stacks.A!.reason, 'measurement broke');
    assert.equal(result.measurements[1]!.stacks.A!.status, 'ok');
  });

  it('refuses duplicate stack ids', () => {
    assert.throws(() => new EvaluationRun([stack('A'), stack('A')], new MeasurementRegistry(), settingsFor('smoke'), {} as never), /unique/);
  });
});

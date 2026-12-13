import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { AutocannonLoadGenerator } from '../../src/adapters/autocannon-load-generator.ts';
import { ConstantRateLoadGenerator } from '../../src/adapters/constant-rate-load-generator.ts';
import { NodeCommandRunner } from '../../src/adapters/node-command-runner.ts';
import { NodeProcessSupervisor } from '../../src/adapters/node-process-supervisor.ts';
import { ProcFsProcessSampler } from '../../src/adapters/procfs-process-sampler.ts';
import { defaultRegistry, HEADLINES } from '../../src/catalog.ts';
import { EvaluationRun } from '../../src/orchestration/evaluation-run.ts';
import { EnvironmentProbe } from '../../src/orchestration/environment-probe.ts';
import { settingsFor } from '../../src/orchestration/settings.ts';
import { MarkdownReportRenderer } from '../../src/report/markdown-report-renderer.ts';
import { referenceStack } from '../support/reference-stack.ts';

describe('EvaluationRun against the reference server run as a separate process', () => {
  it('measures cold start, parity, resource use and latency, and renders the report', async () => {
    const stack = referenceStack(18190);
    const smoke = settingsFor('smoke');
    const settings = { ...smoke, coldStartRuns: 2, load: { ...smoke.load, durationSeconds: 0.5, warmupSeconds: 0.2 }, resourceUse: { idleSeconds: 0.3, loadSeconds: 0.6, sampleIntervalMs: 100 } };
    const commands = new NodeCommandRunner();
    const registry = defaultRegistry().select(['cold-start', 'functional-parity', 'resource-use', 'page-route', 'latency-throughput']);
    const result = await new EvaluationRun([stack], registry, settings, {
      commands,
      supervisor: new NodeProcessSupervisor(),
      sampler: new ProcFsProcessSampler(),
      loadGenerators: { 'max-throughput': new AutocannonLoadGenerator(), 'fixed-rate': new ConstantRateLoadGenerator() },
    }).run({ workDir: await mkdtemp(join(tmpdir(), 'stack-eval-int-')), environment: await new EnvironmentProbe(commands).describe([]) });

    const outcome = (id: string) => result.measurements.find((m) => m.id === id)!.stacks.REF!;
    const value = (id: string, key: string) => outcome(id).metrics.find((m) => m.key === key)?.value;
    assert.equal(outcome('cold-start').status, 'ok');
    assert.ok((value('cold-start', 'median') as number) > 0);
    assert.equal(value('functional-parity', 'passed'), value('functional-parity', 'total'));
    assert.ok((value('resource-use', 'reference server (node).peak') as number) > 1);
    assert.equal(outcome('page-route').status, 'skipped');
    const latency = outcome('latency-throughput');
    assert.equal(latency.status, 'ok', latency.reason);
    for (const endpoint of ['list', 'search', 'get', 'write']) {
      assert.equal(value('latency-throughput', `${endpoint}.fixed-rate.errors`), 0, endpoint);
      assert.ok((value('latency-throughput', `${endpoint}.max-throughput.rps`) as number) > 0, endpoint);
    }
    const md = new MarkdownReportRenderer(HEADLINES).render(result);
    assert.match(md, /## API latency and throughput/);
    assert.match(md, /\| Metric \| Unit \| REF \|/);
  });
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { PACKAGE_DIR } from '../support/reference-stack.ts';

/**
 * One tiny real run of the CLI against stack A (the Go hub): builds the
 * binary into a temporary BIN_DIR, then runs the smoke profile with short
 * durations. Needs Go and the hub-framework checkout; port 8080 must be free.
 */
const hubDir = join(PACKAGE_DIR, '../..');

describe('stack-eval CLI, smoke profile, against stack A', { skip: !existsSync(join(hubDir, 'apps/queerglobal/main.go')) && 'hub-framework checkout not found' }, () => {
  it('builds, runs live and cold measurements, and writes results.json and report.md', async () => {
    const binDir = await mkdtemp(join(tmpdir(), 'stack-eval-e2e-bin-'));
    const outDir = await mkdtemp(join(tmpdir(), 'stack-eval-e2e-out-'));
    execFileSync('go', ['build', '-o', join(binDir, 'queerglobal'), './apps/queerglobal'], { cwd: hubDir, env: { ...process.env, CGO_ENABLED: '0' }, stdio: 'inherit' });
    execFileSync('node', [
      'bin/stack-eval.ts', '--stack', 'stacks/a-go-hub.yaml', '--profile', 'smoke', '--skip-build',
      '--only', 'cold-start,functional-parity,resource-use,latency-throughput', '--out', outDir, '--work-dir', join(outDir, 'work'),
    ], { cwd: PACKAGE_DIR, env: { ...process.env, HUB: hubDir, BIN_DIR: binDir }, stdio: 'inherit', timeout: 240_000 });

    const result = JSON.parse(await readFile(join(outDir, 'results.json'), 'utf8')) as { measurements: { id: string; stacks: Record<string, { status: string; reason?: string; metrics: { key: string; value: unknown }[] }> }[] };
    const outcome = (id: string) => result.measurements.find((m) => m.id === id)!.stacks.A!;
    for (const id of ['cold-start', 'functional-parity', 'resource-use', 'latency-throughput']) assert.equal(outcome(id).status, 'ok', `${id}: ${outcome(id).reason}`);
    const value = (id: string, key: string) => outcome(id).metrics.find((m) => m.key === key)?.value;
    assert.equal(value('functional-parity', 'passed'), 9);
    assert.equal(value('latency-throughput', 'list.fixed-rate.errors'), 0);
    assert.ok((value('resource-use', 'Go server (queerglobal).peak') as number) > 1);
    const report = await readFile(join(outDir, 'report.md'), 'utf8');
    assert.match(report, /## Cold start/);
    assert.match(report, /\| Cases passed \| cases \| 9 \|/);
  });
});

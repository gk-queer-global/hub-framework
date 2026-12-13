/**
 * End-to-end: the CLI prepares a real stack A workspace (Go hub app), then
 * grades it on a real build and server. Needs Go and git on the PATH and
 * `npm run setup` done; uses ports 9140 to 9143.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { HARNESS_DIR } from '../../src/harness.ts';

const CLI = join(HARNESS_DIR, 'bin/evals.ts');

interface CliRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const cli = (...args: string[]): CliRun => {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd: HARNESS_DIR, encoding: 'utf8', timeout: 600_000 });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
};

const readResult = async (file: string): Promise<Record<string, any>> => JSON.parse(await readFile(file, 'utf8'));

let root: string;

describe('stack A end to end through the CLI', () => {
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'evals-e2e-'));
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('grades an unmodified add-field workspace as unresolved, for the right reasons', async () => {
    const workspace = join(root, 'add-field');
    const prepared = cli('prepare', 'a', 'add-field', workspace);
    assert.equal(prepared.status, 0, prepared.stderr);
    assert.equal(JSON.parse(prepared.stdout).brief, 'TASK.md');
    const brief = await readFile(join(workspace, 'TASK.md'), 'utf8');
    assert.match(brief, /contactEmail/);
    assert.doesNotMatch(brief, /01-contact-email-round-trip/, 'the brief must not reveal hidden case files');

    const out = join(root, 'add-field.json');
    const graded = cli('grade', 'a', 'add-field', workspace, '--port', '9140', '--out', out);
    assert.equal(graded.status, 1, `expected exit 1 (unresolved)\n${graded.stdout}\n${graded.stderr}`);

    const result = await readResult(out);
    assert.equal(result.resolved, false);
    assert.deepEqual(result.parts, { build: true, failToPass: false, passToPass: true, ownTests: true });
    assert.ok(result.failToPass.cases.length > 0);
    assert.ok(result.failToPass.cases.every((c: { passed: boolean }) => !c.passed), 'every hidden case fails before any change');
    assert.equal(result.change.filesChanged, 0);
  });

  it('grades add-endpoint with the stack A reference patch as resolved', async () => {
    const workspace = join(root, 'add-endpoint');
    assert.equal(cli('prepare', 'a', 'add-endpoint', workspace).status, 0);
    execFileSync('git', ['apply', join(HARNESS_DIR, 'tasks/add-endpoint/reference/stack-a.patch')], { cwd: workspace });

    const out = join(root, 'add-endpoint.json');
    const graded = cli('grade', 'a', 'add-endpoint', workspace, '--port', '9142', '--out', out);
    assert.equal(graded.status, 0, `expected exit 0 (resolved)\n${graded.stdout}\n${graded.stderr}`);

    const result = await readResult(out);
    assert.equal(result.resolved, true);
    assert.equal(result.change.filesChanged, 6);
    assert.ok(result.change.files.includes('apps/queerglobal/internal/resource/stats.go'), 'new files count as changes');
  });
});

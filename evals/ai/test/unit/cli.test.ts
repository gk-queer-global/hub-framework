import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createCli } from '../../src/cli/default-cli.ts';
import { Harness } from '../../src/harness.ts';
import { result } from '../support/builders.ts';

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (line: string) => out.push(line), err: (line: string) => err.push(line) }, out, err };
};

describe('CLI', () => {
  it('prints usage for help and exits 2 for unknown commands', async () => {
    const help = capture();
    assert.equal(await createCli(help.io).run(['help']), 0);
    for (const name of ['prepare', 'grade', 'report', 'check-baseline', 'check-reference', 'list']) assert.match(help.out.join('\n'), new RegExp(`\\b${name}\\b`));
    const unknown = capture();
    assert.equal(await createCli(unknown.io).run(['frobnicate']), 2);
    assert.match(unknown.err.join('\n'), /unknown command "frobnicate"/);
  });

  it('exits 2 with the command usage on a wrong command line', async () => {
    const run = capture();
    assert.equal(await createCli(run.io, () => Harness.load()).run(['grade', 'a', 'add-field', '/tmp/x']), 2);
    assert.match(run.err.join('\n'), /--port is required/);
    const port = capture();
    assert.equal(await createCli(port.io, () => Harness.load()).run(['grade', 'a', 'add-field', '/tmp/x', '--port', 'abc', '--out', 'r.json']), 2);
    assert.match(port.err.join('\n'), /--port must be a whole number/);
  });

  it('renders a report from a folder of results, skipping other JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'evals-cli-'));
    try {
      await writeFile(join(dir, 'r1.json'), JSON.stringify(result({ task: 'add-field', stack: 'a' })));
      await writeFile(join(dir, 'notes.json'), JSON.stringify({ hello: 'world' }));
      const run = capture();
      assert.equal(await createCli(run.io, () => Harness.load()).run(['report', dir]), 0);
      const markdown = run.out.join('\n');
      assert.match(markdown, /\| add-field \| a \| 1 \| 1 \| 1\.00 \|/);
      assert.match(markdown, /\| tighten-validation \| b \| 0 \| 0 \| – \|/, 'every task and stack is listed');
      assert.match(run.err.join('\n'), /skipped .*notes\.json/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

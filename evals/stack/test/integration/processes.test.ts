import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { describe, it } from 'node:test';
import { NodeCommandRunner } from '../../src/adapters/node-command-runner.ts';
import { NodeProcessSupervisor, PortBusyError, ServerStartError } from '../../src/adapters/node-process-supervisor.ts';
import { PortProbe } from '../../src/adapters/port-probe.ts';
import { ProcFsProcessSampler } from '../../src/adapters/procfs-process-sampler.ts';
import { command } from '../support/fakes.ts';
import { PACKAGE_DIR, referenceStack } from '../support/reference-stack.ts';

describe('NodeProcessSupervisor', () => {
  it('starts a server process, reports time to the first 200, and frees the port on stop', async () => {
    const stack = referenceStack(18181);
    const server = await new NodeProcessSupervisor().start(stack.server);
    try {
      assert.ok(server.readyAfterMs > 0 && server.readyAfterMs < 20_000);
      assert.equal((await fetch(`${stack.baseUrl}/health`)).status, 200);
      const tree = await new ProcFsProcessSampler().tree(server.pid);
      assert.ok(tree.some((p) => p.comm === 'node' && p.rssBytes > 1024 * 1024 && p.cpuSeconds > 0), JSON.stringify(tree));
    } finally {
      await server.stop();
    }
    assert.equal(await PortProbe.isListening('127.0.0.1', 18181), false);
  });

  it('readiness waits for the server: a delayed start shows in readyAfterMs', async () => {
    const stack = referenceStack(18182);
    const server = await new NodeProcessSupervisor().start(stack.server, { env: { START_DELAY_MS: '600' } });
    await server.stop();
    assert.ok(server.readyAfterMs >= 600, `${server.readyAfterMs}`);
  });

  it('fails clearly when the process exits before answering', async () => {
    const spec = { ...referenceStack(18183).server, run: 'echo bad config >&2; exit 3' };
    await assert.rejects(new NodeProcessSupervisor().start(spec), (e: unknown) => e instanceof ServerStartError && /exited \(3\)[\s\S]*bad config/.test(e.message));
  });

  it('refuses to start on a port another process holds, and leaves that process alone', async () => {
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(18184, '127.0.0.1', r));
    try {
      await assert.rejects(new NodeProcessSupervisor().start(referenceStack(18184).server), PortBusyError);
      assert.equal(await PortProbe.isListening('127.0.0.1', 18184), true);
    } finally {
      blocker.close();
    }
  });
});

describe('NodeCommandRunner', () => {
  const runner = new NodeCommandRunner();

  it('captures output, exit code and environment', async () => {
    const result = await runner.run({ ...command('echo "$GREETING"; echo oops >&2; exit 4'), env: { GREETING: 'hi' } });
    assert.equal(result.exitCode, 4);
    assert.equal(result.stdout, 'hi\n');
    assert.equal(result.stderr, 'oops\n');
  });

  it('kills a command that runs past its timeout', async () => {
    const result = await runner.run({ ...command('sleep 5'), timeoutMs: 200 });
    assert.equal(result.timedOut, true);
    assert.notEqual(result.exitCode, 0);
    assert.ok(result.durationMs < 3000);
  });

  it('runs in the given directory', async () => {
    const result = await runner.run({ ...command('pwd'), cwd: PACKAGE_DIR });
    assert.equal(result.stdout.trim(), PACKAGE_DIR.replace(/\/$/, ''));
  });
});

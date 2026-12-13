import { type ChildProcess, spawn } from 'node:child_process';
import type { ServerSpec } from '../domain/stack.ts';
import type { ProcessSupervisor, RunningServer, StartOptions } from '../ports/process-supervisor.ts';
import { PortProbe } from './port-probe.ts';

const OUTPUT_TAIL = 16_000;

export class PortBusyError extends Error {
  constructor(baseUrl: string) {
    super(`port of ${baseUrl} is already in use by a process this run did not start; stop it and retry`);
    this.name = 'PortBusyError';
  }
}

export class ServerStartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerStartError';
  }
}

/**
 * Spawns a server with `sh -c` as the leader of a new process group, polls its
 * health path until the first 200, and stops the whole group (SIGTERM, then
 * SIGKILL after a grace period) so child processes such as workerd go too.
 */
export class NodeProcessSupervisor implements ProcessSupervisor {
  readonly #gracePeriodMs: number;
  readonly #baseEnv: Readonly<Record<string, string | undefined>>;

  constructor(options: { gracePeriodMs?: number; baseEnv?: Readonly<Record<string, string | undefined>> } = {}) {
    this.#gracePeriodMs = options.gracePeriodMs ?? 5000;
    this.#baseEnv = options.baseEnv ?? process.env;
  }

  async start(spec: ServerSpec, options: StartOptions = {}): Promise<RunningServer> {
    const { host, port } = PortProbe.hostAndPort(spec.baseUrl);
    if (!(await PortProbe.waitUntilFree(host, port, 3000))) throw new PortBusyError(spec.baseUrl);
    const spawnedAt = performance.now();
    const child = spawn('sh', ['-c', spec.run], {
      cwd: spec.cwd,
      env: { ...this.#baseEnv, ...spec.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let output = '';
    const keep = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-OUTPUT_TAIL); };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const stop = () => this.#stop(child, exited, host, port);
    try {
      const readyAfterMs = await this.#waitForHealth(spec, child, spawnedAt, options.pollIntervalMs ?? 5, () => output);
      return { pid: child.pid ?? -1, baseUrl: spec.baseUrl, readyAfterMs, output: () => output, stop };
    } catch (error) {
      await stop();
      throw error;
    }
  }

  async #waitForHealth(spec: ServerSpec, child: ChildProcess, spawnedAt: number, pollMs: number, output: () => string): Promise<number> {
    const url = `${spec.baseUrl}${spec.healthPath}`;
    const deadline = spawnedAt + spec.readyTimeoutMs;
    while (performance.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new ServerStartError(`server exited (${child.exitCode ?? child.signalCode}) before ${url} answered:\n${output().slice(-3000)}`);
      }
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
        await response.arrayBuffer();
        if (response.status === 200) return performance.now() - spawnedAt;
      } catch { /* not listening yet */ }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    throw new ServerStartError(`${url} did not answer 200 within ${spec.readyTimeoutMs} ms:\n${output().slice(-3000)}`);
  }

  async #stop(child: ChildProcess, exited: Promise<void>, host: string, port: number): Promise<void> {
    const pid = child.pid;
    if (pid !== undefined && child.exitCode === null && child.signalCode === null) {
      this.#signalGroup(pid, 'SIGTERM');
      const timedOut = await Promise.race([exited.then(() => false), new Promise<boolean>((r) => setTimeout(() => r(true), this.#gracePeriodMs))]);
      if (timedOut) this.#signalGroup(pid, 'SIGKILL');
    }
    if (pid !== undefined) this.#signalGroup(pid, 'SIGKILL'); // leftover children of the group, if any
    await PortProbe.waitUntilFree(host, port, this.#gracePeriodMs * 2);
  }

  #signalGroup(pid: number, signal: NodeJS.Signals): void {
    try {
      process.kill(-pid, signal);
    } catch { /* group already gone */ }
  }
}

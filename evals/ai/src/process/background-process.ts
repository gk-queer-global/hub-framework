import { type ChildProcess, spawn } from 'node:child_process';
import { killGroup } from './process-runner.ts';

export interface BackgroundProcessSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
}

/** Raised when a server does not become healthy. */
export class ServerStartError extends Error {
  readonly output: string;

  constructor(message: string, output: string) {
    super(message);
    this.name = 'ServerStartError';
    this.output = output;
  }
}

/**
 * A long-running process (a server) started in its own process group, with
 * its output kept for failure reports. Stopping it stops the whole group,
 * first politely, then by force.
 */
export class BackgroundProcess {
  readonly #spec: BackgroundProcessSpec;
  #child: ChildProcess | undefined;
  #output = '';

  constructor(spec: BackgroundProcessSpec) {
    this.#spec = spec;
  }

  get output(): string {
    return this.#output;
  }

  get running(): boolean {
    return this.#child !== undefined && this.#child.exitCode === null && this.#child.signalCode === null;
  }

  start(): void {
    if (this.#child) throw new Error('process already started');
    const child = spawn(this.#spec.command, [...this.#spec.args], {
      cwd: this.#spec.cwd,
      env: { ...process.env, ...this.#spec.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    const collect = (chunk: Buffer): void => {
      this.#output = (this.#output + chunk.toString()).slice(-20_000);
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    child.on('error', (error) => collect(Buffer.from(`\n${error.message}\n`)));
    this.#child = child;
  }

  /** Polls `url` until it answers 2xx, the process exits, or the time runs out. */
  async waitUntilHealthy(url: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!this.running) throw new ServerStartError(`${this.#spec.command} exited before ${url} answered`, this.#output);
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
        if (response.ok) return;
      } catch {
        // not listening yet
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new ServerStartError(`${url} did not answer within ${timeoutMs} ms`, this.#output);
  }

  async stop(graceMs = 5000): Promise<void> {
    const child = this.#child;
    if (!child || !this.running) return;
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    killGroup(child.pid, 'SIGTERM');
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, graceMs))]);
    if (this.running) {
      killGroup(child.pid, 'SIGKILL');
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, graceMs))]);
    }
  }
}

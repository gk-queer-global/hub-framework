import { spawn } from 'node:child_process';
import type { CommandSpec } from '../domain/stack.ts';
import type { CommandResult, CommandRunner } from '../ports/command-runner.ts';

const MAX_CAPTURE = 4 * 1024 * 1024;

/** Runs commands with `sh -c` in their own process group, capturing output. */
export class NodeCommandRunner implements CommandRunner {
  readonly #baseEnv: Readonly<Record<string, string | undefined>>;
  readonly #echo: boolean;

  constructor(options: { baseEnv?: Readonly<Record<string, string | undefined>>; echo?: boolean } = {}) {
    this.#baseEnv = options.baseEnv ?? process.env;
    this.#echo = options.echo ?? false;
  }

  run(command: CommandSpec, extraEnv: Readonly<Record<string, string>> = {}): Promise<CommandResult> {
    const started = performance.now();
    return new Promise((resolve, reject) => {
      const child = spawn('sh', ['-c', command.run], {
        cwd: command.cwd,
        env: { ...this.#baseEnv, ...command.env, ...extraEnv },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const capture = (current: string, chunk: Buffer) => (current.length > MAX_CAPTURE ? current : current + chunk.toString());
      child.stdout.on('data', (chunk: Buffer) => { stdout = capture(stdout, chunk); if (this.#echo) process.stdout.write(chunk); });
      child.stderr.on('data', (chunk: Buffer) => { stderr = capture(stderr, chunk); if (this.#echo) process.stderr.write(chunk); });
      const timer = setTimeout(() => {
        timedOut = true;
        if (child.pid !== undefined) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
      }, command.timeoutMs);
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        resolve({ exitCode: code ?? (signal ? 128 : 1), stdout, stderr, durationMs: performance.now() - started, timedOut });
      });
    });
  }
}

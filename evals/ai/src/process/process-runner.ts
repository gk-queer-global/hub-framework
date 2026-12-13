import { spawn } from 'node:child_process';
import { CommandOutcome } from '../domain/command-outcome.ts';

/** One command to run to completion. */
export interface CommandSpec {
  /** Short name shown in results, such as `go test`. */
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  /** Added to (and overriding) the harness's own environment. */
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
}

/** Port for running commands, so tests can swap in a fake. */
export interface ProcessRunner {
  run(spec: CommandSpec): Promise<CommandOutcome>;
}

/** Default time a command may take before it is stopped. */
export const DEFAULT_COMMAND_TIMEOUT_MS = 10 * 60_000;

/**
 * Runs commands with `child_process.spawn`, capturing combined output. The
 * command runs in its own process group so a timeout stops its children too.
 */
export class NodeProcessRunner implements ProcessRunner {
  readonly #echo: boolean;

  /** @param echo also stream output to the harness's stderr (for long runs watched by a person). */
  constructor(options: { echo?: boolean } = {}) {
    this.#echo = options.echo ?? false;
  }

  async run(spec: CommandSpec): Promise<CommandOutcome> {
    const started = performance.now();
    const timeoutMs = spec.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    const display = [spec.command, ...spec.args].join(' ');
    return new Promise<CommandOutcome>((resolve) => {
      let output = '';
      let timedOut = false;
      const child = spawn(spec.command, [...spec.args], {
        cwd: spec.cwd,
        env: { ...process.env, ...spec.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      const collect = (chunk: Buffer): void => {
        output += chunk.toString();
        if (output.length > 4 * CommandOutcome.OUTPUT_TAIL) output = output.slice(-2 * CommandOutcome.OUTPUT_TAIL);
        if (this.#echo) process.stderr.write(chunk);
      };
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);
      const timer = setTimeout(() => {
        timedOut = true;
        killGroup(child.pid, 'SIGKILL');
      }, timeoutMs);
      const finish = (exitCode: number | null, extra = ''): void => {
        clearTimeout(timer);
        resolve(new CommandOutcome({ label: spec.label, command: display, exitCode, durationMs: performance.now() - started, timedOut, output: output + extra }));
      };
      child.once('error', (error) => finish(null, `\n${error.message}`));
      child.once('close', (code) => finish(code));
    });
  }
}

/** Sends a signal to a whole process group, ignoring a group that is already gone. */
export function killGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // already gone
    }
  }
}

import type { CommandSpec } from '../domain/stack.ts';

export interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly timedOut: boolean;
}

/** Runs one shell command to completion. */
export interface CommandRunner {
  run(command: CommandSpec, extraEnv?: Readonly<Record<string, string>>): Promise<CommandResult>;
}

export class CommandFailedError extends Error {
  readonly result: CommandResult;

  constructor(command: CommandSpec, result: CommandResult) {
    const tail = (result.stderr || result.stdout).trim().split('\n').slice(-15).join('\n');
    super(`${command.name} ${result.timedOut ? 'timed out' : `exited with ${result.exitCode}`}${tail ? `:\n${tail}` : ''}`);
    this.name = 'CommandFailedError';
    this.result = result;
  }
}

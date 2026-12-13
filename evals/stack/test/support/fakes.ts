import type { CommandSpec, ServerSpec } from '../../src/domain/stack.ts';
import type { CommandResult, CommandRunner } from '../../src/ports/command-runner.ts';
import type { ProcessSupervisor, RunningServer } from '../../src/ports/process-supervisor.ts';

/** Records commands and answers with scripted results (default: success, empty output). */
export class FakeCommandRunner implements CommandRunner {
  readonly calls: CommandSpec[] = [];
  readonly #answers: ((command: CommandSpec) => Partial<CommandResult> | undefined)[] = [];

  answer(fn: (command: CommandSpec) => Partial<CommandResult> | undefined): this {
    this.#answers.push(fn);
    return this;
  }

  async run(command: CommandSpec): Promise<CommandResult> {
    this.calls.push(command);
    const scripted = this.#answers.map((fn) => fn(command)).find((a) => a !== undefined) ?? {};
    return { exitCode: 0, stdout: '', stderr: '', durationMs: 1, timedOut: false, ...scripted };
  }
}

/** Pretends to start servers; records starts and stops. */
export class FakeSupervisor implements ProcessSupervisor {
  readonly started: ServerSpec[] = [];
  stopped = 0;

  async start(spec: ServerSpec): Promise<RunningServer> {
    this.started.push(spec);
    return { pid: 1, baseUrl: spec.baseUrl, readyAfterMs: 42, output: () => '', stop: async () => { this.stopped += 1; } };
  }
}

export const command = (run: string, name = run): CommandSpec => ({ name, cwd: '.', run, env: {}, timeoutMs: 10_000 });

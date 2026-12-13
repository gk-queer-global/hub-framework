import { TemplateString } from '../config/template.ts';
import type { CommandSpec } from '../domain/stack.ts';
import { CommandFailedError, type CommandResult, type CommandRunner } from '../ports/command-runner.ts';

/** Runs commands in order, resolving deferred ${NAME} placeholders first; stops at the first failure. */
export class CommandSteps {
  readonly #runner: CommandRunner;

  constructor(runner: CommandRunner) {
    this.#runner = runner;
  }

  static resolve(command: CommandSpec, variables: Readonly<Record<string, string>>): CommandSpec {
    const r = (text: string) => TemplateString.resolve(text, variables);
    return { ...command, cwd: r(command.cwd), run: r(command.run), env: Object.fromEntries(Object.entries(command.env).map(([k, v]) => [k, r(v)])) };
  }

  async runAll(commands: readonly CommandSpec[], variables: Readonly<Record<string, string>> = {}, extraEnv: Readonly<Record<string, string>> = {}): Promise<CommandResult[]> {
    const results: CommandResult[] = [];
    for (const command of commands) {
      const resolved = CommandSteps.resolve(command, variables);
      const result = await this.#runner.run(resolved, extraEnv);
      if (result.exitCode !== 0) throw new CommandFailedError(resolved, result);
      results.push(result);
    }
    return results;
  }
}

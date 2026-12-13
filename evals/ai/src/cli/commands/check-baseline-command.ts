import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Command, type CommandContext, integerOption, positionals } from '../command.ts';

/** `check-baseline <stack|all> <task|all> --port N`: proves the hidden cases fail on unmodified workspaces. */
export class CheckBaselineCommand implements Command {
  readonly name = 'check-baseline';
  readonly usage = 'check-baseline <stack|all> <task|all> --port <n> [--out <dir>] [--keep]';
  readonly summary = 'Prepare each workspace, grade it unmodified, and check: builds, every hidden case fails, only declared originals fail, own tests as declared. Exit 0 when every check holds.';

  async run(args: readonly string[], context: CommandContext): Promise<number> {
    const { values, positionals: rest } = parseArgs({ args: [...args], allowPositionals: true, options: { port: { type: 'string' }, out: { type: 'string' }, keep: { type: 'boolean', default: false } } });
    const [stackArg, taskArg] = positionals(rest, ['stack', 'task']) as [string, string];
    const port = integerOption(values, 'port', { min: 1, max: 65534, required: true })!;
    const harness = await context.harness();
    const stacks = stackArg === 'all' ? harness.stacks.ids : [stackArg];
    const tasks = taskArg === 'all' ? harness.tasks.ids : [taskArg];
    let allHold = true;
    for (const stack of stacks) {
      for (const task of tasks) {
        const check = await harness.checkBaseline(stack, task, { port, keepWorkspace: values.keep });
        allHold &&= check.verdict.holds;
        context.io.out(`${check.verdict.format()}\n  prepare ${Math.round(check.prepareMs / 1000)} s, grade ${Math.round(check.result.timings.totalMs / 1000)} s${values.keep ? `, workspace ${check.prepared.dir}` : ''}`);
        if (values.out) {
          const dir = resolve(values.out);
          await mkdir(dir, { recursive: true });
          await writeFile(join(dir, `baseline-${stack}-${task}.json`), `${JSON.stringify({ verdict: check.verdict, prepareMs: check.prepareMs, result: check.result }, null, 2)}\n`, 'utf8');
        }
      }
    }
    return allHold ? 0 : 1;
  }
}

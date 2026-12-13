import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Command, type CommandContext, positionals } from '../command.ts';

/** `prepare <stack> <task> <dir>`: makes a solver workspace. */
export class PrepareCommand implements Command {
  readonly name = 'prepare';
  readonly usage = 'prepare <stack> <task> <dir>';
  readonly summary = 'Copy the stack into a new git repository at <dir> (no evals/, no hidden cases), seed the bug if any, write TASK.md, commit the baseline.';

  async run(args: readonly string[], context: CommandContext): Promise<number> {
    const { positionals: values } = parseArgs({ args: [...args], allowPositionals: true, options: {} });
    const [stack, task, dir] = positionals(values, ['stack', 'task', 'dir']) as [string, string, string];
    const harness = await context.harness();
    const started = performance.now();
    const prepared = await harness.prepare(stack, task, resolve(dir));
    context.io.out(JSON.stringify({ stack, task, dir: prepared.dir, brief: prepared.briefPath, baselineCommit: prepared.baselineCommit, prepareMs: Math.round(performance.now() - started) }, null, 2));
    return 0;
  }
}

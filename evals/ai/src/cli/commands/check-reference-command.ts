import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Command, type CommandContext, positionals } from '../command.ts';

/** `check-reference <task|all>`: proves the hidden cases pass on the reference solution. */
export class CheckReferenceCommand implements Command {
  readonly name = 'check-reference';
  readonly usage = 'check-reference <task|all> [--out <dir>]';
  readonly summary = 'Grade each task\'s reference solution (in-memory reference server variant): every hidden and original case must pass; and its modelled baseline: every hidden case must fail.';

  async run(args: readonly string[], context: CommandContext): Promise<number> {
    const { values, positionals: rest } = parseArgs({ args: [...args], allowPositionals: true, options: { out: { type: 'string' } } });
    const [taskArg] = positionals(rest, ['task']) as [string];
    const harness = await context.harness();
    const tasks = taskArg === 'all' ? harness.tasks.ids : [taskArg];
    let allHold = true;
    for (const task of tasks) {
      const check = await harness.checkReference(task);
      allHold &&= check.solution.holds && check.baseline.holds;
      context.io.out(`${check.solution.format()}\n${check.baseline.format()}`);
      if (values.out) {
        const dir = resolve(values.out);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, `reference-${task}.json`), `${JSON.stringify({ solution: check.solution, baseline: check.baseline }, null, 2)}\n`, 'utf8');
      }
    }
    return allHold ? 0 : 1;
  }
}

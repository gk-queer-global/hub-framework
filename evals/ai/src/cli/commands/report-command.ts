import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MarkdownReport } from '../../reporting/markdown-report.ts';
import { ResultStore } from '../../reporting/result-store.ts';
import { type Command, type CommandContext, positionals } from '../command.ts';

/** `report <results-dir> [--out report.md]`: renders the Markdown table. */
export class ReportCommand implements Command {
  readonly name = 'report';
  readonly usage = 'report <results-dir> [--out <report.md>]';
  readonly summary = 'Read every grade result JSON under <results-dir> and print (or write) the pass@1 table per task per stack, with totals and solver columns.';

  async run(args: readonly string[], context: CommandContext): Promise<number> {
    const { values, positionals: rest } = parseArgs({ args: [...args], allowPositionals: true, options: { out: { type: 'string' } } });
    const [dir] = positionals(rest, ['results-dir']) as [string];
    const harness = await context.harness();
    const { results, skipped } = await new ResultStore().readAll(resolve(dir));
    for (const file of skipped) context.io.err(`# skipped ${file.file}: ${file.reason}`);
    const markdown = new MarkdownReport().render(results, { tasks: harness.tasks.ids, stacks: harness.stacks.ids });
    if (values.out) await writeFile(resolve(values.out), markdown, 'utf8');
    context.io.out(markdown);
    return 0;
  }
}

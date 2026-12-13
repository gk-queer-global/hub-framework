import { type Command, type CommandContext, positionals } from '../command.ts';

/** `list`: prints the configured stacks and tasks. */
export class ListCommand implements Command {
  readonly name = 'list';
  readonly usage = 'list';
  readonly summary = 'Print the configured stacks (with their pinned sources) and the tasks.';

  async run(args: readonly string[], context: CommandContext): Promise<number> {
    positionals(args, []);
    const harness = await context.harness();
    for (const stack of harness.stacks.all()) context.io.out(`stack ${stack.id}: ${stack.name}\n  source: ${stack.describeSource()}`);
    for (const task of harness.tasks.all()) context.io.out(`task ${task.id}: ${task.title}${task.hasSeededBug ? ' (seeded bug)' : ''}`);
    return 0;
  }
}

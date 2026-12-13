import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { SolverMetrics } from '../../domain/solver-metrics.ts';
import { ResultStore } from '../../reporting/result-store.ts';
import { type Command, type CommandContext, integerOption, positionals, UsageError } from '../command.ts';

/** `grade <stack> <task> <dir> --port N --out result.json`: grades a solved workspace. */
export class GradeCommand implements Command {
  readonly name = 'grade';
  readonly usage = 'grade <stack> <task> <dir> --port <n> --out <result.json> [--agent <name>] [--solver-tokens <n>] [--tool-calls <n>] [--wall-time <seconds>] [--skip-own-tests]';
  readonly summary = 'Build and start the workspace, run hidden (FAIL_TO_PASS) then original (PASS_TO_PASS) cases, run own tests, write the result JSON. Exit 0 resolved, 1 unresolved, 2 error. Stack b also uses port n+1.';

  async run(args: readonly string[], context: CommandContext): Promise<number> {
    const { values, positionals: rest } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        port: { type: 'string' },
        out: { type: 'string' },
        agent: { type: 'string' },
        'solver-tokens': { type: 'string' },
        'tool-calls': { type: 'string' },
        'wall-time': { type: 'string' },
        'skip-own-tests': { type: 'boolean', default: false },
      },
    });
    const [stack, task, dir] = positionals(rest, ['stack', 'task', 'dir']) as [string, string, string];
    const port = integerOption(values, 'port', { min: 1, max: 65534, required: true })!;
    if (!values.out) throw new UsageError('--out is required');
    const wallTime = values['wall-time'] === undefined ? undefined : Number(values['wall-time']);
    if (wallTime !== undefined && !Number.isFinite(wallTime)) throw new UsageError('--wall-time must be a number of seconds');
    const tokens = integerOption(values, 'solver-tokens', { min: 0 });
    const toolCalls = integerOption(values, 'tool-calls', { min: 0 });
    const solver = new SolverMetrics({
      ...(values.agent === undefined ? {} : { agent: values.agent }),
      ...(tokens === undefined ? {} : { tokens }),
      ...(toolCalls === undefined ? {} : { toolCalls }),
      ...(wallTime === undefined ? {} : { wallTimeSeconds: wallTime }),
    });
    const harness = await context.harness();
    const result = (await harness.grade(stack, task, resolve(dir), { port, skipOwnTests: values['skip-own-tests'] })).withSolver(solver);
    await new ResultStore().write(result, resolve(values.out));
    context.io.out(result.summary());
    return result.resolved ? 0 : 1;
  }
}

import type { GradeResult } from '../domain/grade-result.ts';
import { PassAtK } from '../domain/pass-at-k.ts';

/** All attempts at one task on one stack. */
export class AttemptGroup {
  readonly task: string;
  readonly stack: string;
  readonly results: readonly GradeResult[];

  constructor(task: string, stack: string, results: readonly GradeResult[]) {
    this.task = task;
    this.stack = stack;
    this.results = Object.freeze([...results]);
  }

  get attempts(): number {
    return this.results.length;
  }

  get resolved(): number {
    return this.results.filter((result) => result.resolved).length;
  }

  get passAt1(): number | undefined {
    return new PassAtK(this.attempts, this.resolved).estimate(1);
  }

  count(part: (result: GradeResult) => boolean): number {
    return this.results.filter(part).length;
  }

  /** Sum of a solver measurement over the attempts that have it; undefined when none has it. */
  solverTotal(read: (result: GradeResult) => number | undefined): number | undefined {
    const values = this.results.map(read).filter((value): value is number => value !== undefined);
    return values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0);
  }
}

export interface ReportOptions {
  /** Tasks to list even without results, in this order. */
  readonly tasks?: readonly string[];
  /** Stacks to list even without results, in this order. */
  readonly stacks?: readonly string[];
  readonly title?: string;
}

const formatRate = (value: number | undefined): string => (value === undefined ? '–' : value.toFixed(2));
const formatNumber = (value: number | undefined): string => (value === undefined ? '' : String(Math.round(value)));
const ratio = (count: number, total: number): string => (total === 0 ? '–' : `${count}/${total}`);

/**
 * Renders grade results as Markdown: pass@1 per task per stack (Chen et
 * al. 2021, c/n over the graded attempts), the three graded parts on their
 * own, totals per stack, and the solver columns (tokens, tool calls, wall
 * time) filled from results that carry them and left blank otherwise.
 */
export class MarkdownReport {
  render(results: readonly GradeResult[], options: ReportOptions = {}): string {
    const tasks = unique([...(options.tasks ?? []), ...results.map((result) => result.task.value)]);
    const stacks = unique([...(options.stacks ?? []), ...results.map((result) => result.stack.value)]);
    const groups = new Map<string, AttemptGroup>();
    for (const task of tasks) {
      for (const stack of stacks) {
        groups.set(`${task}|${stack}`, new AttemptGroup(task, stack, results.filter((result) => result.task.value === task && result.stack.value === stack)));
      }
    }
    const lines = [
      `# ${options.title ?? 'AI coding-agent evaluation report'}`,
      '',
      'Score: pass@1 = resolved attempts / graded attempts (Chen et al. 2021). Resolved = builds, every hidden FAIL_TO_PASS case passes, every original PASS_TO_PASS case passes and the stack\'s own tests pass (SWE-bench, Jimenez et al. 2024). The code-quality judge score is reported separately.',
      '',
      '## Per task',
      '',
      '| Task | Stack | Attempts | Resolved | pass@1 | FAIL_TO_PASS | PASS_TO_PASS | Own tests | Solver tokens | Tool calls | Wall time (s) |',
      '| --- | --- | --: | --: | --: | --: | --: | --: | --: | --: | --: |',
    ];
    for (const task of tasks) {
      for (const stack of stacks) {
        const group = groups.get(`${task}|${stack}`)!;
        lines.push(
          `| ${task} | ${stack} | ${group.attempts} | ${group.resolved} | ${formatRate(group.passAt1)} | ${ratio(group.count((r) => r.failToPass.allPassed), group.attempts)} | ${ratio(group.count((r) => r.passToPass.allPassed), group.attempts)} | ${ratio(group.count((r) => r.ownTests.succeeded), group.attempts)} | ${formatNumber(group.solverTotal((r) => r.solver.tokens))} | ${formatNumber(group.solverTotal((r) => r.solver.toolCalls))} | ${formatNumber(group.solverTotal((r) => r.solver.wallTimeSeconds))} |`,
        );
      }
    }
    lines.push(
      '',
      '## Per stack',
      '',
      'pass@1 here is the mean of the per-task pass@1 over tasks with at least one attempt.',
      '',
      '| Stack | Tasks attempted | Attempts | Resolved | Mean pass@1 | Solver tokens | Tool calls | Wall time (s) |',
      '| --- | --: | --: | --: | --: | --: | --: | --: |',
    );
    for (const stack of stacks) {
      const stackGroups = tasks.map((task) => groups.get(`${task}|${stack}`)!).filter((group) => group.attempts > 0);
      const rates = stackGroups.map((group) => group.passAt1).filter((rate): rate is number => rate !== undefined);
      const mean = rates.length === 0 ? undefined : rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
      const total = (read: (result: GradeResult) => number | undefined): number | undefined => {
        const sums = stackGroups.map((group) => group.solverTotal(read)).filter((value): value is number => value !== undefined);
        return sums.length === 0 ? undefined : sums.reduce((sum, value) => sum + value, 0);
      };
      lines.push(
        `| ${stack} | ${stackGroups.length} | ${stackGroups.reduce((sum, group) => sum + group.attempts, 0)} | ${stackGroups.reduce((sum, group) => sum + group.resolved, 0)} | ${formatRate(mean)} | ${formatNumber(total((r) => r.solver.tokens))} | ${formatNumber(total((r) => r.solver.toolCalls))} | ${formatNumber(total((r) => r.solver.wallTimeSeconds))} |`,
      );
    }
    lines.push('');
    return lines.join('\n');
  }
}

const unique = (values: readonly string[]): string[] => [...new Set(values)];

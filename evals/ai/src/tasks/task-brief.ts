import type { StackId } from '../domain/identifiers.ts';
import type { TaskDefinition } from './task-definition.ts';

/**
 * Renders TASK.md, the only instructions a solver gets: the stack-neutral
 * prompt, the stack's "where things live" hint, how to build, run and test
 * the stack, and how the work is graded (without the hidden cases).
 */
export class TaskBrief {
  readonly #task: TaskDefinition;
  readonly #stack: StackId;
  readonly #guide: string;
  readonly #contractCasesPath: string;

  constructor(task: TaskDefinition, stack: StackId, guide: string, contractCasesPath: string) {
    this.#task = task;
    this.#stack = stack;
    this.#guide = guide;
    this.#contractCasesPath = contractCasesPath;
  }

  render(): string {
    return [
      `# ${this.#task.title}`,
      '',
      this.#task.prompt,
      '',
      '## Where things live',
      '',
      this.#task.hintFor(this.#stack),
      '',
      '## Build, run and test',
      '',
      this.#guide.trim(),
      '',
      '## How your work is checked',
      '',
      '- Hidden HTTP tests check the behaviour described above against a freshly built server with an empty database.',
      `- The existing HTTP contract suite (the nine cases in \`${this.#contractCasesPath}\`) must still pass. Do not edit those cases; the grader uses its own copy.`,
      "- The project's existing test suites must still pass. Adding tests for your change is encouraged.",
      '- Code quality is reviewed separately: fit with the existing object model, tests added, readability.',
      '- Leave your change in this folder. Committing is optional; the grader reads the working tree.',
      '',
    ].join('\n');
  }
}

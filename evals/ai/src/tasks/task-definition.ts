import { InvalidValueError, StackId, TaskId } from '../domain/identifiers.ts';

/** What the unmodified prepared workspace of one stack is expected to do when graded. */
export interface BaselineExpectation {
  /** Original (PASS_TO_PASS) case files that the seeded bug breaks; every other original must pass. */
  readonly originalFailures: readonly string[];
  /** Whether the stack's own test suites pass before the solver changes anything. */
  readonly ownTestsPass: boolean;
}

export interface TaskDefinitionInit {
  readonly id: TaskId;
  readonly title: string;
  readonly prompt: string;
  readonly hints: ReadonlyMap<string, string>;
  readonly seededBugs: ReadonlyMap<string, string>;
  readonly hiddenCasesDir: string;
  readonly baseline: ReadonlyMap<string, BaselineExpectation>;
  readonly notes: string;
}

const DEFAULT_BASELINE: BaselineExpectation = Object.freeze({ originalFailures: Object.freeze([]), ownTestsPass: true });

/**
 * One task of the task set: the stack-neutral prompt the solver reads, a
 * short per-stack hint about where things live, an optional seeded bug per
 * stack (a patch applied while preparing the workspace) and the folder of
 * hidden conformance cases that grade it.
 */
export class TaskDefinition {
  readonly id: TaskId;
  readonly title: string;
  readonly prompt: string;
  readonly hiddenCasesDir: string;
  readonly notes: string;
  readonly #hints: ReadonlyMap<string, string>;
  readonly #seededBugs: ReadonlyMap<string, string>;
  readonly #baseline: ReadonlyMap<string, BaselineExpectation>;

  constructor(init: TaskDefinitionInit) {
    if (init.title.trim() === '') throw new InvalidValueError(`task ${init.id}: title must not be empty`);
    if (init.prompt.trim() === '') throw new InvalidValueError(`task ${init.id}: prompt must not be empty`);
    this.id = init.id;
    this.title = init.title.trim();
    this.prompt = init.prompt.trim();
    this.hiddenCasesDir = init.hiddenCasesDir;
    this.notes = init.notes.trim();
    this.#hints = new Map(init.hints);
    this.#seededBugs = new Map(init.seededBugs);
    this.#baseline = new Map(init.baseline);
  }

  /** Stacks this task has a hint for, which are the stacks it can run on. */
  get stacks(): StackId[] {
    return [...this.#hints.keys()].sort().map((value) => StackId.of(value));
  }

  supports(stack: StackId): boolean {
    return this.#hints.has(stack.value);
  }

  hintFor(stack: StackId): string {
    const hint = this.#hints.get(stack.value);
    if (hint === undefined) throw new InvalidValueError(`task ${this.id} has no hint for stack ${stack}`);
    return hint.trim();
  }

  /** Absolute path of the patch that seeds the bug on this stack, if the task has one. */
  seededBugFor(stack: StackId): string | undefined {
    return this.#seededBugs.get(stack.value);
  }

  get hasSeededBug(): boolean {
    return this.#seededBugs.size > 0;
  }

  baselineFor(stack: StackId): BaselineExpectation {
    return this.#baseline.get(stack.value) ?? DEFAULT_BASELINE;
  }
}

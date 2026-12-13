import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CaseSuite } from './conformance/case-suite.ts';
import type { GradeResult } from './domain/grade-result.ts';
import { GitChangeInspector, NoChangeInspector } from './grading/change-inspector.ts';
import { type GradeOptions, Grader, type ProgressListener } from './grading/grader.ts';
import { BaselinePolicy, ReferencePolicy, type Verdict } from './grading/verdicts.ts';
import { NodeProcessRunner, type ProcessRunner } from './process/process-runner.ts';
import { ReferenceSolutions } from './reference/reference-solutions.ts';
import { ReferenceStack } from './reference/reference-stack.ts';
import { createGoHubStack } from './stacks/go-hub-stack.ts';
import type { PreparedWorkspace, StackAdapter } from './stacks/stack-adapter.ts';
import { type HarnessConfig, StackConfigLoader } from './stacks/stack-config.ts';
import { AdapterTypeRegistry, StackRegistry } from './stacks/stack-registry.ts';
import { createWorkerStack } from './stacks/worker-stack.ts';
import type { TaskCatalog } from './tasks/task-catalog.ts';
import { TaskLoader } from './tasks/task-loader.ts';

/** The evals/ai folder (where stacks.yaml and tasks/ live). */
export const HARNESS_DIR = fileURLToPath(new URL('..', import.meta.url));

/** The adapter types stacks.yaml can name. */
export const defaultAdapterTypes = (): AdapterTypeRegistry =>
  new AdapterTypeRegistry().register('go-hub', createGoHubStack).register('cloudflare-worker', createWorkerStack);

export interface HarnessOptions {
  readonly harnessDir?: string;
  readonly runner?: ProcessRunner;
  readonly adapterTypes?: AdapterTypeRegistry;
  readonly references?: ReferenceSolutions;
  readonly progress?: ProgressListener;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

/** A baseline check: the grade of an unmodified workspace and whether it behaved as declared. */
export interface BaselineCheck {
  readonly prepared: PreparedWorkspace;
  readonly prepareMs: number;
  readonly result: GradeResult;
  readonly verdict: Verdict;
}

/**
 * Composition root and facade: loads stacks.yaml and the task catalog,
 * wires adapters, suites and graders, and offers the operations the CLI
 * and the tests use.
 */
export class Harness {
  readonly config: HarnessConfig;
  readonly tasks: TaskCatalog;
  readonly stacks: StackRegistry;
  readonly references: ReferenceSolutions;
  readonly #runner: ProcessRunner;
  readonly #progress: ProgressListener;
  readonly #original: CaseSuite;

  private constructor(init: { config: HarnessConfig; tasks: TaskCatalog; stacks: StackRegistry; references: ReferenceSolutions; runner: ProcessRunner; progress: ProgressListener; original: CaseSuite }) {
    this.config = init.config;
    this.tasks = init.tasks;
    this.stacks = init.stacks;
    this.references = init.references;
    this.#runner = init.runner;
    this.#progress = init.progress;
    this.#original = init.original;
  }

  static async load(options: HarnessOptions = {}): Promise<Harness> {
    const harnessDir = options.harnessDir ?? HARNESS_DIR;
    const runner = options.runner ?? new NodeProcessRunner();
    const config = await new StackConfigLoader(options.environment).load(join(harnessDir, 'stacks.yaml'));
    const tasks = await new TaskLoader().loadCatalog(join(harnessDir, 'tasks'));
    const stacks = StackRegistry.fromConfig(config, options.adapterTypes ?? defaultAdapterTypes(), runner);
    tasks.assertCovers(stacks.all().map((stack) => stack.id));
    return new Harness({
      config,
      tasks,
      stacks,
      references: options.references ?? ReferenceSolutions.standard(),
      runner,
      progress: options.progress ?? (() => {}),
      original: await CaseSuite.load('original', config.originalCasesDir),
    });
  }

  get originalCases(): CaseSuite {
    return this.#original;
  }

  hiddenCases(task: string): Promise<CaseSuite> {
    return CaseSuite.load('hidden', this.tasks.get(task).hiddenCasesDir);
  }

  prepare(stack: string, task: string, dir: string): Promise<PreparedWorkspace> {
    return this.stacks.get(stack).prepareWorkspace(this.tasks.get(task), dir);
  }

  async grade(stack: string, task: string, dir: string, options: GradeOptions): Promise<GradeResult> {
    return this.#grade(this.stacks.get(stack), task, dir, options, new GitChangeInspector(this.#runner));
  }

  /** Prepares a throwaway workspace, grades it unmodified and judges it against the task's baseline declaration. */
  async checkBaseline(stack: string, task: string, options: GradeOptions & { keepWorkspace?: boolean }): Promise<BaselineCheck> {
    const dir = await mkdtemp(join(tmpdir(), `evals-baseline-${stack}-${task}-`));
    try {
      const started = performance.now();
      this.#progress(`preparing ${task} on ${stack} in ${dir}`);
      const prepared = await this.prepare(stack, task, join(dir, 'workspace'));
      const prepareMs = Math.round(performance.now() - started);
      const result = await this.grade(stack, task, prepared.dir, options);
      return { prepared, prepareMs, result, verdict: new BaselinePolicy().judge(this.tasks.get(task), result) };
    } finally {
      if (!options.keepWorkspace) await rm(dir, { recursive: true, force: true });
    }
  }

  /** Grades the task's reference solution and its modelled baseline on the in-memory reference server. */
  async checkReference(task: string, port = 0): Promise<{ solution: Verdict; baseline: Verdict; results: { solution: GradeResult; baseline: GradeResult } }> {
    const definition = this.tasks.get(task);
    const pair = this.references.get(definition.id);
    const options = { port, adminToken: 'reference-admin-token' };
    const solution = await this.#grade(new ReferenceStack('reference', pair.solution), task, '(reference)', options, new NoChangeInspector());
    const baseline = await this.#grade(new ReferenceStack('reference', pair.baseline), task, '(reference)', options, new NoChangeInspector());
    return {
      solution: new ReferencePolicy().judge(definition, solution),
      baseline: new BaselinePolicy().judge(definition, baseline),
      results: { solution, baseline },
    };
  }

  async #grade(stack: StackAdapter, task: string, dir: string, options: GradeOptions, changes: GitChangeInspector | NoChangeInspector): Promise<GradeResult> {
    const definition = this.tasks.get(task);
    const grader = new Grader(stack, this.#original, changes, this.#progress);
    return grader.grade(definition, await this.hiddenCases(definition.id.value), dir, options);
  }
}

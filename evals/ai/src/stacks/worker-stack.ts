import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { CommandOutcome, CommandSequenceOutcome } from '../domain/command-outcome.ts';
import type { StackId } from '../domain/identifiers.ts';
import type { CommandSpec, ProcessRunner } from '../process/process-runner.ts';
import type { TaskDefinition } from '../tasks/task-definition.ts';
import { DependencyPlan, LinkedDirectoryCopy } from '../workspace/dependency-provisioner.ts';
import { GitArchiveSource, GitTreeWithSubmodules } from '../workspace/source-tree.ts';
import { ProcessServer } from './server-process.ts';
import type { PreparedWorkspace, RunningServer, StackAdapter, StartOptions } from './stack-adapter.ts';
import type { AdapterContext } from './stack-registry.ts';
import { WorkspacePreparer, type WorkspaceRecipe } from './workspace-preparer.ts';

const EDGE_DIR = 'vendor/hub-framework/edge';
/** Keeps wrangler quiet and offline-friendly. */
const WRANGLER_ENV = { CI: 'true', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

/**
 * Prototype B: qg-application, a React Router app on one Cloudflare Worker
 * with D1, using the TypeScript hub library vendored at
 * `vendor/hub-framework/edge` (a git submodule upstream, plain files in the
 * workspace). Runs under `wrangler dev` (workerd) on a fresh local D1.
 * `wrangler dev` also needs an inspector port; it uses the server port + 1.
 */
export class WorkerStack implements StackAdapter {
  readonly id: StackId;
  readonly name: string;
  readonly #runner: ProcessRunner;
  readonly #recipe: WorkspaceRecipe;

  constructor(context: AdapterContext) {
    this.id = context.config.id;
    this.name = context.config.name;
    this.#runner = context.runner;
    const parent = new GitArchiveSource(context.runner, { repo: context.config.repo, ref: context.config.ref, exclude: context.config.exclude });
    this.#recipe = {
      stack: this.id,
      source: new GitTreeWithSubmodules(context.runner, parent, context.config.submodules),
      dependencies: new DependencyPlan([
        new LinkedDirectoryCopy(context.runner, join(context.config.repo, 'node_modules'), 'node_modules'),
        new LinkedDirectoryCopy(context.runner, join(context.harness.conformanceRunnerDir, 'node_modules'), 'vendor/hub-framework/conformance/runner/node_modules'),
      ]),
      contractCasesPath: 'vendor/hub-framework/conformance/cases',
      guide: WorkerStack.GUIDE,
      afterPrepare: async (dir) => {
        const outcome = await this.#runner.run(this.#buildEdge(dir));
        if (!outcome.succeeded) throw new Error(`building the edge library failed:\n${outcome.outputTail}`);
      },
    };
  }

  static readonly GUIDE = [
    'Node project at the repository root; the hub library is plain files in `vendor/hub-framework/edge` (a submodule upstream). Read `README.md` and `package.json`. Packages are already installed: do not run `npm run setup` or `npm run edge:build` (they reinstall packages).',
    '',
    '```sh',
    '(cd vendor/hub-framework/edge && ../../../node_modules/.bin/tsc -p tsconfig.build.json)   # rebuild the hub library after changing edge/src',
    'npm run build                                                                             # build the Worker',
    'E2E_PORT=9000 npm run test:e2e        # build, fresh local D1, wrangler dev on the port, HTTP contract suite + page tests',
    'npm run typecheck && npm run test:unit && npm run test:integration                       # existing app tests',
    '(cd vendor/hub-framework/edge && npm run typecheck && npm test)                           # existing hub library tests',
    '```',
    '',
    'To run the server yourself: `cp .dev.vars.example .dev.vars && npm run db:migrate:local && npx wrangler dev --port 9000`.',
  ].join('\n');

  describeSource(): string {
    return this.#recipe.source.describe();
  }

  workspaceGuide(): string {
    return WorkerStack.GUIDE;
  }

  prepareWorkspace(task: TaskDefinition, dir: string): Promise<PreparedWorkspace> {
    return new WorkspacePreparer(this.#runner).prepare(this.#recipe, task, dir);
  }

  async build(dir: string): Promise<CommandSequenceOutcome> {
    return this.#sequence([
      this.#buildEdge(dir),
      { label: 'react-router build', command: this.#bin(dir, 'react-router'), args: ['build'], cwd: dir, timeoutMs: 5 * 60_000 },
    ]);
  }

  async start(dir: string, scratchDir: string, options: StartOptions): Promise<RunningServer> {
    const persistTo = join(scratchDir, 'd1');
    await mkdir(persistTo, { recursive: true });
    const migrate = await this.#runner.run({
      label: 'wrangler d1 migrations apply',
      command: this.#bin(dir, 'wrangler'),
      args: ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persistTo],
      cwd: dir,
      env: WRANGLER_ENV,
      timeoutMs: 2 * 60_000,
    });
    if (!migrate.succeeded) throw new Error(`migrations failed:\n${migrate.outputTail}`);
    return ProcessServer.start(
      {
        command: this.#bin(dir, 'wrangler'),
        args: [
          'dev',
          '--port', String(options.port),
          '--inspector-port', String(options.port + 1),
          '--persist-to', persistTo,
          '--var', `ADMIN_TOKEN:${options.adminToken}`,
          '--show-interactive-dev-session=false',
        ],
        cwd: dir,
        env: WRANGLER_ENV,
      },
      `http://localhost:${options.port}`,
      90_000,
    );
  }

  async runOwnTests(dir: string): Promise<CommandSequenceOutcome> {
    const edge = join(dir, EDGE_DIR);
    const npm = (label: string, cwd: string, script: string): CommandSpec => ({ label, command: 'npm', args: ['run', script], cwd, env: WRANGLER_ENV, timeoutMs: 10 * 60_000 });
    return this.#sequence(
      [
      npm('app typecheck', dir, 'typecheck'),
      npm('app unit', dir, 'test:unit'),
      npm('app integration', dir, 'test:integration'),
      npm('edge typecheck', edge, 'typecheck'),
      npm('edge tests', edge, 'test'),
      ],
      { stopOnFailure: false },
    );
  }

  #buildEdge(dir: string): CommandSpec {
    return { label: 'edge library build', command: this.#bin(dir, 'tsc'), args: ['-p', 'tsconfig.build.json'], cwd: join(dir, EDGE_DIR), timeoutMs: 5 * 60_000 };
  }

  #bin(dir: string, name: string): string {
    return join(dir, 'node_modules/.bin', name);
  }

  /** Runs commands in order; with `stopOnFailure` (the default) later ones are recorded as skipped after a failure. */
  async #sequence(specs: readonly CommandSpec[], options: { stopOnFailure?: boolean } = {}): Promise<CommandSequenceOutcome> {
    const outcomes: CommandOutcome[] = [];
    for (const spec of specs) {
      if ((options.stopOnFailure ?? true) && outcomes.some((outcome) => !outcome.succeeded)) {
        outcomes.push(CommandOutcome.skipped(spec.label, 'an earlier command failed'));
        continue;
      }
      outcomes.push(await this.#runner.run(spec));
    }
    return new CommandSequenceOutcome(outcomes);
  }
}

export const createWorkerStack = (context: AdapterContext): StackAdapter => new WorkerStack(context);

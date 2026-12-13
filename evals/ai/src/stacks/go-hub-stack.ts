import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { CommandSequenceOutcome } from '../domain/command-outcome.ts';
import type { StackId } from '../domain/identifiers.ts';
import type { ProcessRunner } from '../process/process-runner.ts';
import type { TaskDefinition } from '../tasks/task-definition.ts';
import { DependencyPlan, LinkedDirectoryCopy } from '../workspace/dependency-provisioner.ts';
import { GitArchiveSource } from '../workspace/source-tree.ts';
import { ProcessServer } from './server-process.ts';
import type { PreparedWorkspace, RunningServer, StackAdapter, StartOptions } from './stack-adapter.ts';
import type { AdapterContext } from './stack-registry.ts';
import { WorkspacePreparer, type WorkspaceRecipe } from './workspace-preparer.ts';

const BINARY = 'queerglobal';

/**
 * Prototype A: the Go hub app in `apps/queerglobal` of hub-framework (plus
 * the hub internals it extends). Builds a static binary, runs it on a fresh
 * SQLite file and tests with `go test ./...` from the repository root.
 */
export class GoHubStack implements StackAdapter {
  readonly id: StackId;
  readonly name: string;
  readonly #runner: ProcessRunner;
  readonly #recipe: WorkspaceRecipe;

  constructor(context: AdapterContext) {
    this.id = context.config.id;
    this.name = context.config.name;
    this.#runner = context.runner;
    const source = new GitArchiveSource(context.runner, { repo: context.config.repo, ref: context.config.ref, exclude: context.config.exclude });
    this.#recipe = {
      stack: this.id,
      source,
      dependencies: new DependencyPlan([new LinkedDirectoryCopy(context.runner, join(context.harness.conformanceRunnerDir, 'node_modules'), 'conformance/runner/node_modules')]),
      contractCasesPath: 'conformance/cases',
      guide: GoHubStack.GUIDE,
    };
  }

  static readonly GUIDE = [
    'Go module at the repository root. The app is `apps/queerglobal`; read `apps/queerglobal/README.md` and `docs/manual-test-steps.md`.',
    '',
    '```sh',
    'CGO_ENABLED=0 go build -o /tmp/qg ./apps/queerglobal                  # build',
    'ADMIN_TOKEN=t PORT=9000 DB_PATH=/tmp/qg.db \\',
    '  HUB_CONFIG_DIR=$PWD/apps/queerglobal/hubconfig /tmp/qg              # run (any free port, fresh DB_PATH for an empty database)',
    'go test ./...                                                         # existing tests (unit + integration)',
    '(cd conformance/runner && ADMIN_TOKEN=t node bin/conformance.ts \\',
    '  --base-url http://localhost:9000 --cases ../cases)                  # HTTP contract suite against the running server',
    '```',
  ].join('\n');

  describeSource(): string {
    return this.#recipe.source.describe();
  }

  workspaceGuide(): string {
    return GoHubStack.GUIDE;
  }

  prepareWorkspace(task: TaskDefinition, dir: string): Promise<PreparedWorkspace> {
    return new WorkspacePreparer(this.#runner).prepare(this.#recipe, task, dir);
  }

  async build(dir: string, scratchDir: string): Promise<CommandSequenceOutcome> {
    const outcome = await this.#runner.run({
      label: 'go build',
      command: 'go',
      args: ['build', '-o', join(scratchDir, BINARY), './apps/queerglobal'],
      cwd: dir,
      env: { CGO_ENABLED: '0' },
      timeoutMs: 5 * 60_000,
    });
    return new CommandSequenceOutcome([outcome]);
  }

  async start(dir: string, scratchDir: string, options: StartOptions): Promise<RunningServer> {
    const dataDir = join(scratchDir, 'data');
    await mkdir(dataDir, { recursive: true });
    return ProcessServer.start(
      {
        command: join(scratchDir, BINARY),
        args: [],
        cwd: dir,
        env: {
          ADMIN_TOKEN: options.adminToken,
          PORT: String(options.port),
          DB_PATH: join(dataDir, 'queerglobal.db'),
          HUB_CONFIG_DIR: join(dir, 'apps/queerglobal/hubconfig'),
          LOG_LEVEL: 'warn',
        },
      },
      `http://127.0.0.1:${options.port}`,
      30_000,
    );
  }

  async runOwnTests(dir: string): Promise<CommandSequenceOutcome> {
    const outcome = await this.#runner.run({ label: 'go test ./...', command: 'go', args: ['test', './...'], cwd: dir, timeoutMs: 15 * 60_000 });
    return new CommandSequenceOutcome([outcome]);
  }
}

export const createGoHubStack = (context: AdapterContext): StackAdapter => new GoHubStack(context);

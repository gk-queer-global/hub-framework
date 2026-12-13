import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { StackId } from '../../src/domain/identifiers.ts';
import { NodeProcessRunner } from '../../src/process/process-runner.ts';
import { WorkspaceNotEmptyError, WorkspacePreparer } from '../../src/stacks/workspace-preparer.ts';
import { TaskLoader } from '../../src/tasks/task-loader.ts';
import { DependencyPlan, LinkedDirectoryCopy } from '../../src/workspace/dependency-provisioner.ts';
import { GitWorkspace } from '../../src/workspace/git-workspace.ts';
import { GitArchiveSource } from '../../src/workspace/source-tree.ts';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });

let root: string;
let repo: string;
let ref: string;
const runner = new NodeProcessRunner();

describe('workspace preparation on a small git repository', () => {
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'evals-ws-test-'));
    repo = join(root, 'source');
    await mkdir(join(repo, 'evals/ai/tasks/t/cases'), { recursive: true });
    await mkdir(join(repo, 'app/target'), { recursive: true });
    await mkdir(join(root, 'deps/pkg'), { recursive: true });
    await writeFile(join(repo, '.gitignore'), 'target/\nnode_modules/\n');
    await writeFile(join(repo, 'app/search.txt'), 'match every word\n');
    await writeFile(join(repo, 'app/target/kept.txt'), 'tracked despite the ignore rule\n');
    await writeFile(join(repo, 'evals/ai/tasks/t/cases/01-secret.yaml'), 'hidden: true\n');
    await writeFile(join(root, 'deps/pkg/index.js'), 'export {}\n');
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'add', '-A');
    git(repo, 'add', '-f', 'app/target/kept.txt');
    git(repo, 'commit', '-q', '-m', 'source');
    ref = git(repo, 'rev-parse', 'HEAD').trim();
    await writeFile(join(repo, 'app/search.txt'), 'uncommitted edit must not leak\n');
    await mkdir(join(root, 'task/bugs'), { recursive: true });
    await writeFile(
      join(root, 'task/bugs/a.patch'),
      ['--- a/app/search.txt', '+++ b/app/search.txt', '@@ -1 +1 @@', '-match every word', '+match any word', ''].join('\n'),
    );
  });

  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const task = () =>
    new TaskLoader().parse('id: t\ntitle: Seeded task\nprompt: Fix it.\nhints: { a: Look in app. }\nseededBug: { a: bugs/a.patch }\n', join(root, 'task'));

  it('exports the pinned ref without evals/, seeds the bug, writes TASK.md and commits one baseline', async () => {
    const dir = join(root, 'ws1');
    const prepared = await new WorkspacePreparer(runner).prepare(
      {
        stack: StackId.of('a'),
        source: new GitArchiveSource(runner, { repo, ref, exclude: ['evals'] }),
        dependencies: new DependencyPlan([new LinkedDirectoryCopy(runner, join(root, 'deps'), 'node_modules')]),
        guide: 'build with make',
        contractCasesPath: 'conformance/cases',
      },
      task(),
      dir,
    );
    assert.equal(prepared.briefPath, 'TASK.md');
    assert.equal(existsSync(join(dir, 'evals')), false, 'no evals folder, so no hidden cases');
    assert.equal(await readFile(join(dir, 'app/search.txt'), 'utf8'), 'match any word\n', 'seeded bug applied to the committed ref, not the working copy');
    assert.match(await readFile(join(dir, 'TASK.md'), 'utf8'), /# Seeded task[\s\S]*Look in app\.[\s\S]*build with make/);
    assert.ok(existsSync(join(dir, 'node_modules/pkg/index.js')), 'dependencies linked');
    assert.equal(git(dir, 'rev-list', '--count', 'HEAD').trim(), '1');
    assert.equal(git(dir, 'rev-parse', 'eval-baseline^{commit}').trim(), prepared.baselineCommit);
    const tracked = git(dir, 'ls-files').split('\n');
    assert.ok(tracked.includes('app/target/kept.txt'), 'source files matching an ignore rule stay tracked');
    assert.ok(!tracked.some((file) => file.startsWith('node_modules/')), 'dependencies are not committed');
    assert.equal(git(dir, 'status', '--porcelain').trim(), '', 'clean working tree after prepare');
    assert.equal((await new GitWorkspace(runner, dir).changeSummary()).isEmpty, true);
  });

  it("measures the solver's change against the baseline, committed or not", async () => {
    const dir = join(root, 'ws2');
    await new WorkspacePreparer(runner).prepare(
      { stack: StackId.of('a'), source: new GitArchiveSource(runner, { repo, ref, exclude: ['evals'] }), dependencies: new DependencyPlan([]), guide: 'g', contractCasesPath: 'c' },
      task(),
      dir,
    );
    await writeFile(join(dir, 'app/search.txt'), 'match every word\nand more\n');
    await writeFile(join(dir, 'app/target/kept.txt'), 'changed\n');
    await writeFile(join(dir, 'app/new.txt'), 'new file\n');
    git(dir, 'add', 'app/new.txt');
    git(dir, 'commit', '-q', '-m', 'solver commit');
    const change = await new GitWorkspace(runner, dir).changeSummary();
    assert.deepEqual([...change.files].sort(), ['app/new.txt', 'app/search.txt', 'app/target/kept.txt']);
    assert.equal(change.filesChanged, 3);
    assert.ok(change.insertions >= 3);
  });

  it('refuses a folder that is not empty', async () => {
    const dir = join(root, 'busy');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'x'), 'x');
    await assert.rejects(
      new WorkspacePreparer(runner).prepare({ stack: StackId.of('a'), source: new GitArchiveSource(runner, { repo, ref }), dependencies: new DependencyPlan([]), guide: 'g', contractCasesPath: 'c' }, task(), dir),
      WorkspaceNotEmptyError,
    );
  });
});

describe('dependency provisioning', () => {
  it('hard-links by default and makes independent copies on request', async () => {
    const base = await mkdtemp(join(tmpdir(), 'evals-deps-test-'));
    try {
      await mkdir(join(base, 'installed/pkg'), { recursive: true });
      await writeFile(join(base, 'installed/pkg/index.js'), 'original\n');
      const linkedDir = join(base, 'linked');
      const copiedDir = join(base, 'copied');
      await mkdir(linkedDir);
      await mkdir(copiedDir);

      await new LinkedDirectoryCopy(runner, join(base, 'installed'), 'node_modules', { copy: false }).provision(linkedDir);
      await new LinkedDirectoryCopy(runner, join(base, 'installed'), 'node_modules', { copy: true }).provision(copiedDir);
      const source = await stat(join(base, 'installed/pkg/index.js'));

      assert.equal((await stat(join(linkedDir, 'node_modules/pkg/index.js'))).ino, source.ino);
      assert.notEqual((await stat(join(copiedDir, 'node_modules/pkg/index.js'))).ino, source.ino);
      assert.equal(await readFile(join(copiedDir, 'node_modules/pkg/index.js'), 'utf8'), 'original\n');
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

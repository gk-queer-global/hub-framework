import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { StackId } from '../../src/domain/identifiers.ts';
import { TaskBrief } from '../../src/tasks/task-brief.ts';
import { TaskLoader } from '../../src/tasks/task-loader.ts';

const tasksDir = fileURLToPath(new URL('../../tasks', import.meta.url));

describe('TaskBrief', () => {
  it('holds the prompt, the stack hint, the guide and the contract cases path', async () => {
    const task = await new TaskLoader().loadTask(join(tasksDir, 'add-filter'));
    const brief = new TaskBrief(task, StackId.of('b'), 'GUIDE TEXT', 'vendor/hub-framework/conformance/cases').render();
    assert.ok(brief.startsWith(`# ${task.title}\n`));
    assert.ok(brief.includes(task.prompt));
    assert.ok(brief.includes(task.hintFor(StackId.of('b'))));
    assert.ok(!brief.includes(task.hintFor(StackId.of('a'))), 'the other stack hint is not shown');
    assert.ok(brief.includes('GUIDE TEXT'));
    assert.ok(brief.includes('`vendor/hub-framework/conformance/cases`'));
  });

  it('never leaks a hidden case into the brief', async () => {
    const catalog = await new TaskLoader().loadCatalog(tasksDir);
    for (const task of catalog.all()) {
      for (const stack of task.stacks) {
        const brief = new TaskBrief(task, stack, 'guide', 'cases').render();
        for (const file of await readdir(task.hiddenCasesDir)) {
          assert.ok(!brief.includes(file), `${task.id} brief names hidden file ${file}`);
          const firstStep = /- name: (.+)/.exec(await readFile(join(task.hiddenCasesDir, file), 'utf8'))?.[1];
          if (firstStep) assert.ok(!brief.includes(firstStep), `${task.id} brief quotes hidden step "${firstStep}"`);
        }
      }
    }
  });
});

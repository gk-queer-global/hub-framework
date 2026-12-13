import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CaseSuite } from '../../src/conformance/case-suite.ts';
import { StackId } from '../../src/domain/identifiers.ts';
import { UnknownTaskError } from '../../src/tasks/task-catalog.ts';
import { TaskFormatError, TaskLoader } from '../../src/tasks/task-loader.ts';

const tasksDir = fileURLToPath(new URL('../../tasks', import.meta.url));

const VALID = `
id: sample-task
title: Sample
prompt: |
  Do the thing.
hints:
  a: Look in a.
  b: Look in b.
seededBug:
  a: bugs/a.patch
baseline:
  originalFailures:
    a: [08-search-and-filter.yaml]
  ownTestsPass:
    a: false
`;

describe('TaskLoader.parse', () => {
  it('reads a task and resolves its paths against the task folder', () => {
    const task = new TaskLoader().parse(VALID, '/tasks/sample-task');
    assert.equal(task.id.value, 'sample-task');
    assert.equal(task.prompt, 'Do the thing.');
    assert.deepEqual(task.stacks.map(String), ['a', 'b']);
    assert.equal(task.hintFor(StackId.of('b')), 'Look in b.');
    assert.equal(task.seededBugFor(StackId.of('a')), '/tasks/sample-task/bugs/a.patch');
    assert.equal(task.seededBugFor(StackId.of('b')), undefined);
    assert.equal(task.hiddenCasesDir, '/tasks/sample-task/cases');
    assert.deepEqual(task.baselineFor(StackId.of('a')), { originalFailures: ['08-search-and-filter.yaml'], ownTestsPass: false });
    assert.deepEqual(task.baselineFor(StackId.of('b')), { originalFailures: [], ownTestsPass: true }, 'undeclared stacks default to a clean baseline');
  });

  it('refuses tasks with missing or malformed fields', () => {
    const loader = new TaskLoader();
    assert.throws(() => loader.parse('id: x\ntitle: t\nprompt: p\n', '/t'), TaskFormatError, 'no hints');
    assert.throws(() => loader.parse('id: x\ntitle: t\nhints: { a: h }\n', '/t'), TaskFormatError, 'no prompt');
    assert.throws(() => loader.parse('id: Bad_Id\ntitle: t\nprompt: p\nhints: { a: h }\n', '/t'), /task id/);
    assert.throws(() => loader.parse('id: x\ntitle: t\nprompt: p\nhints: { a: h }\nseededBug: { c: x.patch }\n', '/t'), /stack without a hint/);
    assert.throws(() => loader.parse('id: x\ntitle: t\nprompt: p\nhints: { a: h }\nbaseline: { ownTestsPass: { a: maybe } }\n', '/t'), /true or false/);
  });
});

describe('the task set in tasks/', () => {
  it('has the five tasks, each specified for both stacks', async () => {
    const catalog = await new TaskLoader().loadCatalog(tasksDir);
    assert.deepEqual(catalog.ids, ['add-endpoint', 'add-field', 'add-filter', 'fix-bug', 'tighten-validation']);
    catalog.assertCovers([StackId.of('a'), StackId.of('b')]);
    assert.throws(() => catalog.get('nope'), UnknownTaskError);
  });

  it('has hidden cases that load, and seeded-bug patches that exist', async () => {
    const catalog = await new TaskLoader().loadCatalog(tasksDir);
    for (const task of catalog.all()) {
      const hidden = await CaseSuite.load('hidden', task.hiddenCasesDir);
      assert.ok(hidden.cases.length >= 1, `${task.id} has hidden cases`);
      for (const stack of task.stacks) {
        const patch = task.seededBugFor(stack);
        if (patch !== undefined) assert.ok(existsSync(patch), `${task.id} patch for ${stack} exists`);
      }
    }
    assert.ok(catalog.get('fix-bug').hasSeededBug);
    assert.ok(!catalog.get('add-field').hasSeededBug);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BaselinePolicy, ReferencePolicy } from '../../src/grading/verdicts.ts';
import { TaskLoader } from '../../src/tasks/task-loader.ts';
import { result } from '../support/builders.ts';

const task = new TaskLoader().parse(
  'id: fix-bug\ntitle: t\nprompt: p\nhints: { a: h, b: h }\nbaseline: { originalFailures: { a: [08-search-and-filter.yaml] }, ownTestsPass: { a: false } }\n',
  '/tasks/fix-bug',
);

describe('BaselinePolicy', () => {
  it('holds when hidden cases all fail and exactly the declared originals fail', () => {
    const verdict = new BaselinePolicy().judge(
      task,
      result({ task: 'fix-bug', hidden: { '01.yaml': false }, original: { '01-health.yaml': true, '08-search-and-filter.yaml': false }, ownTests: false }),
    );
    assert.equal(verdict.holds, true, verdict.format());
  });

  it('breaks when a hidden case already passes (it would test nothing)', () => {
    const verdict = new BaselinePolicy().judge(task, result({ task: 'fix-bug', hidden: { '01.yaml': false, '02.yaml': true }, original: { '08-search-and-filter.yaml': false }, ownTests: false }));
    assert.equal(verdict.holds, false);
    assert.equal(verdict.checks.find((check) => !check.ok)?.name, 'every hidden case fails');
  });

  it('breaks when an undeclared original fails or the own tests differ from the declaration', () => {
    const extra = new BaselinePolicy().judge(task, result({ task: 'fix-bug', hidden: { '01.yaml': false }, original: { '01-health.yaml': false, '08-search-and-filter.yaml': false }, ownTests: false }));
    assert.deepEqual(extra.checks.filter((check) => !check.ok).map((check) => check.name), ['originals fail only where declared']);
    const tests = new BaselinePolicy().judge(task, result({ task: 'fix-bug', hidden: { '01.yaml': false }, original: { '08-search-and-filter.yaml': false }, ownTests: true }));
    assert.deepEqual(tests.checks.filter((check) => !check.ok).map((check) => check.name), ['own tests as declared']);
  });

  it('uses a clean default for stacks the task does not declare', () => {
    const verdict = new BaselinePolicy().judge(task, result({ stack: 'b', task: 'fix-bug', hidden: { '01.yaml': false } }));
    assert.equal(verdict.holds, true, verdict.format());
  });
});

describe('ReferencePolicy', () => {
  it('holds only when every hidden and every original case passes', () => {
    assert.equal(new ReferencePolicy().judge(task, result()).holds, true);
    const broken = new ReferencePolicy().judge(task, result({ hidden: { '01.yaml': false } }));
    assert.equal(broken.holds, false);
    assert.match(broken.format(), /NOT every hidden case passes/);
  });
});

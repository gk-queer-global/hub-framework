import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { NoChangeInspector } from '../../src/grading/change-inspector.ts';
import { Grader } from '../../src/grading/grader.ts';
import { Harness } from '../../src/harness.ts';
import { ReferenceStack } from '../../src/reference/reference-stack.ts';
import type { StackAdapter } from '../../src/stacks/stack-adapter.ts';

let harness: Harness;

describe('grader against the reference-server variants', () => {
  before(async () => {
    harness = await Harness.load();
  });

  it('the plain contract reference passes every original case', async () => {
    const grader = new Grader(new ReferenceStack('reference', []), harness.originalCases, new NoChangeInspector());
    const graded = await grader.grade(harness.tasks.get('add-field'), await harness.hiddenCases('add-field'), '(reference)', { port: 0 });
    assert.equal(graded.passToPass.allPassed, true, JSON.stringify(graded.passToPass.cases));
  });

  for (const task of ['add-endpoint', 'add-field', 'add-filter', 'fix-bug', 'tighten-validation']) {
    it(`${task}: hidden cases pass on the reference solution and all fail on the modelled baseline`, async () => {
      const check = await harness.checkReference(task);
      assert.equal(check.solution.holds, true, check.solution.format());
      assert.equal(check.results.solution.resolved, true);
      assert.equal(check.baseline.holds, true, check.baseline.format());
      assert.equal(check.results.baseline.resolved, false);
    });
  }

  it("a task's hidden cases fail on every other task's solution (they test that task, not the contract)", async () => {
    const features = ['add-endpoint', 'add-field', 'add-filter', 'tighten-validation'];
    for (const graded of features) {
      for (const solved of features.filter((other) => other !== graded)) {
        const grader = new Grader(new ReferenceStack('reference', harness.references.get(solved).solution), harness.originalCases, new NoChangeInspector());
        const result = await grader.grade(harness.tasks.get(graded), await harness.hiddenCases(graded), '(reference)', { port: 0 });
        assert.equal(result.failToPass.allFailed, true, `${graded} hidden cases against the ${solved} solution: ${JSON.stringify(result.failToPass.cases)}`);
      }
    }
  });

  it('counts every case as not run when the server cannot start, and stays unresolved', async () => {
    const broken: StackAdapter = Object.assign(Object.create(new ReferenceStack('reference', [])) as StackAdapter, {
      start: async () => {
        throw new Error('address in use');
      },
    });
    const grader = new Grader(broken, harness.originalCases, new NoChangeInspector());
    const result = await grader.grade(harness.tasks.get('add-field'), await harness.hiddenCases('add-field'), '(reference)', { port: 0 });
    assert.equal(result.resolved, false);
    assert.match(result.failToPass.notRunReason ?? '', /server did not start: address in use/);
    assert.equal(result.passToPass.allFailed, true);
    assert.equal(result.ownTests.succeeded, true, 'own tests still run');
  });
});

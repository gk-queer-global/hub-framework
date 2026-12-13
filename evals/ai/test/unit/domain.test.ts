import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ChangeSummary } from '../../src/domain/change-summary.ts';
import { CommandOutcome, CommandSequenceOutcome } from '../../src/domain/command-outcome.ts';
import { GradeResult } from '../../src/domain/grade-result.ts';
import { InvalidValueError, StackId, TaskId } from '../../src/domain/identifiers.ts';
import { PassAtK } from '../../src/domain/pass-at-k.ts';
import { SolverMetrics } from '../../src/domain/solver-metrics.ts';
import { SuiteOutcome } from '../../src/domain/suite-outcome.ts';
import { result, suite } from '../support/builders.ts';

describe('identifiers', () => {
  it('accept lower-case hyphenated slugs and normalise stack case', () => {
    assert.equal(StackId.of(' A ').value, 'a');
    assert.equal(TaskId.of('tighten-validation').value, 'tighten-validation');
    assert.ok(TaskId.of('fix-bug').equals(TaskId.of('fix-bug')));
    assert.ok(!TaskId.of('fix-bug').equals(StackId.of('fix-bug')), 'a task id never equals a stack id');
  });

  it('refuse anything else', () => {
    for (const bad of ['', 'Fix-Bug', 'fix_bug', '-a', 'a-', 'a--b', '../x']) assert.throws(() => TaskId.of(bad), InvalidValueError, bad);
  });
});

describe('PassAtK (Chen et al. 2021 estimator)', () => {
  const binomial = (n: number, k: number): number => (k < 0 || k > n ? 0 : k === 0 ? 1 : (binomial(n - 1, k - 1) * n) / k);
  const direct = (n: number, c: number, k: number): number => 1 - binomial(n - c, k) / binomial(n, k);

  it('is c/n for k = 1', () => {
    assert.equal(new PassAtK(5, 2).estimate(1), 0.4);
    assert.equal(new PassAtK(1, 1).estimate(1), 1);
    assert.equal(new PassAtK(1, 0).estimate(1), 0);
  });

  it('matches the closed form 1 - C(n-c,k)/C(n,k)', () => {
    for (const [n, c, k] of [[10, 3, 2], [10, 3, 5], [20, 1, 10], [7, 0, 3], [7, 7, 3]] as const) {
      assert.ok(Math.abs(new PassAtK(n, c).estimate(k)! - direct(n, c, k)) < 1e-12, `n=${n} c=${c} k=${k}`);
    }
  });

  it('is undefined with fewer attempts than k, and refuses impossible counts', () => {
    assert.equal(new PassAtK(0, 0).estimate(1), undefined);
    assert.equal(new PassAtK(2, 1).estimate(3), undefined);
    assert.throws(() => new PassAtK(2, 3), InvalidValueError);
    assert.throws(() => new PassAtK(2, 1).estimate(0), InvalidValueError);
  });
});

describe('SuiteOutcome', () => {
  it('reduces a runner report and names the first failing step', () => {
    const outcome = suite('hidden', { '01.yaml': true, '02.yaml': false });
    assert.equal(outcome.passedCount, 1);
    assert.deepEqual(outcome.failedFiles, ['02.yaml']);
    assert.equal(outcome.allPassed, false);
    assert.equal(outcome.allFailed, false);
    assert.match(outcome.cases[1]!.failure!, /only step.*expected 200, got 404/);
  });

  it('never calls an empty suite all passed or all failed', () => {
    const empty = suite('hidden', {});
    assert.equal(empty.allPassed, false);
    assert.equal(empty.allFailed, false);
  });

  it('counts every case of a suite that could not run as failed', () => {
    const outcome = SuiteOutcome.notRun('original', ['01.yaml', '02.yaml'], 'build failed');
    assert.equal(outcome.allFailed, true);
    assert.equal(outcome.allPassed, false);
    assert.equal(outcome.notRunReason, 'build failed');
  });
});

describe('CommandSequenceOutcome', () => {
  it('succeeds only when non-empty and every command succeeded', () => {
    const ok = new CommandOutcome({ label: 'a', command: 'a', exitCode: 0, durationMs: 1 });
    const timedOut = new CommandOutcome({ label: 'b', command: 'b', exitCode: 0, durationMs: 1, timedOut: true });
    assert.equal(new CommandSequenceOutcome([ok]).succeeded, true);
    assert.equal(new CommandSequenceOutcome([]).succeeded, false);
    assert.deepEqual(new CommandSequenceOutcome([ok, timedOut]).failedLabels, ['b']);
    assert.equal(CommandOutcome.skipped('c', 'earlier failure').succeeded, false);
  });

  it('keeps only the end of long output', () => {
    const outcome = new CommandOutcome({ label: 'x', command: 'x', exitCode: 1, durationMs: 1, output: `${'a'.repeat(10_000)}LAST` });
    assert.equal(outcome.outputTail.length, CommandOutcome.OUTPUT_TAIL);
    assert.ok(outcome.outputTail.endsWith('LAST'));
  });
});

describe('ChangeSummary', () => {
  it('parses git diff --shortstat in all its forms', () => {
    assert.deepEqual(ChangeSummary.parseShortStat(' 3 files changed, 10 insertions(+), 2 deletions(-)').toJSON(), { filesChanged: 3, insertions: 10, deletions: 2, files: [] });
    assert.deepEqual(ChangeSummary.parseShortStat(' 1 file changed, 1 insertion(+)').toJSON(), { filesChanged: 1, insertions: 1, deletions: 0, files: [] });
    assert.equal(ChangeSummary.parseShortStat('').isEmpty, true);
  });
});

describe('GradeResult', () => {
  it('is resolved only when build, FAIL_TO_PASS, PASS_TO_PASS and own tests all pass', () => {
    assert.equal(result().resolved, true);
    assert.equal(result({ build: false }).resolved, false);
    assert.equal(result({ hidden: { '01.yaml': true, '02.yaml': false } }).resolved, false);
    assert.equal(result({ original: { '01-health.yaml': true, '08-search-and-filter.yaml': false } }).resolved, false);
    assert.equal(result({ ownTests: false }).resolved, false);
  });

  it('records each part separately in JSON', () => {
    const json = result({ ownTests: false }).toJSON();
    assert.equal(json['resolved'], false);
    assert.deepEqual(json['parts'], { build: true, failToPass: true, passToPass: true, ownTests: false });
  });

  it('survives a JSON round trip, solver metrics included', () => {
    const original = result({ hidden: { '01.yaml': false } }).withSolver(new SolverMetrics({ agent: 'agent-x', tokens: 1234, toolCalls: 56, wallTimeSeconds: 78.5 }));
    const copy = GradeResult.fromJSON(JSON.parse(JSON.stringify(original)));
    assert.deepEqual(copy.toJSON(), original.toJSON());
    assert.equal(copy.solver.tokens, 1234);
  });

  it('refuses a result file of another format', () => {
    assert.throws(() => GradeResult.fromJSON({ format: 99 }), /unsupported grade result format/);
  });

  it('refuses negative solver measurements', () => {
    assert.throws(() => new SolverMetrics({ tokens: -1 }), InvalidValueError);
  });
});

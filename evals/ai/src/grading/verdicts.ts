import type { GradeResult } from '../domain/grade-result.ts';
import type { TaskDefinition } from '../tasks/task-definition.ts';

/** One named check inside a verdict. */
export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** Whether a set of checks about a grade result all hold. */
export class Verdict {
  readonly subject: string;
  readonly checks: readonly Check[];

  constructor(subject: string, checks: readonly Check[]) {
    this.subject = subject;
    this.checks = Object.freeze([...checks]);
  }

  get holds(): boolean {
    return this.checks.every((check) => check.ok);
  }

  format(): string {
    return [`${this.holds ? 'HOLDS' : 'BROKEN'} ${this.subject}`, ...this.checks.map((check) => `  ${check.ok ? 'ok ' : 'NOT'} ${check.name}: ${check.detail}`)].join('\n');
  }

  toJSON(): Record<string, unknown> {
    return { subject: this.subject, holds: this.holds, checks: this.checks };
  }
}

const sameSet = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && [...left].sort().every((item, index) => item === [...right].sort()[index]);

/**
 * What an unmodified prepared workspace must do, which proves the grader
 * tests something: it builds, every hidden case fails, exactly the
 * originals the task declares (those the seeded bug breaks) fail, and the
 * own tests pass or fail as declared.
 */
export class BaselinePolicy {
  judge(task: TaskDefinition, result: GradeResult): Verdict {
    const expected = task.baselineFor(result.stack);
    const failingOriginals = result.passToPass.failedFiles;
    return new Verdict(`baseline of ${task.id} on stack ${result.stack}`, [
      { name: 'builds', ok: result.build.succeeded, detail: result.build.succeeded ? 'build succeeded' : `failed: ${result.build.failedLabels.join(', ')}` },
      {
        name: 'every hidden case fails',
        ok: result.failToPass.allFailed && result.failToPass.notRunReason === undefined,
        detail: `${result.failToPass.total - result.failToPass.passedCount}/${result.failToPass.total} failed${result.failToPass.notRunReason ? ` (not run: ${result.failToPass.notRunReason})` : ''}`,
      },
      {
        name: 'originals fail only where declared',
        ok: result.passToPass.notRunReason === undefined && sameSet(failingOriginals, expected.originalFailures),
        detail: `failing: [${failingOriginals.join(', ')}], declared: [${expected.originalFailures.join(', ')}]`,
      },
      {
        name: 'own tests as declared',
        ok: result.ownTests.succeeded === expected.ownTestsPass,
        detail: `own tests ${result.ownTests.succeeded ? 'pass' : `fail (${result.ownTests.failedLabels.join(', ')})`}, declared ${expected.ownTestsPass ? 'pass' : 'fail'}`,
      },
    ]);
  }
}

/** What a reference solution must do: every hidden case and every original passes. */
export class ReferencePolicy {
  judge(task: TaskDefinition, result: GradeResult): Verdict {
    return new Verdict(`reference solution of ${task.id}`, [
      { name: 'every hidden case passes', ok: result.failToPass.allPassed, detail: `${result.failToPass.passedCount}/${result.failToPass.total} passed ${failures(result.failToPass.cases)}` },
      { name: 'every original passes', ok: result.passToPass.allPassed, detail: `${result.passToPass.passedCount}/${result.passToPass.total} passed ${failures(result.passToPass.cases)}` },
    ]);
  }
}

const failures = (cases: readonly { file: string; passed: boolean; failure?: string }[]): string =>
  cases
    .filter((item) => !item.passed)
    .map((item) => `[${item.file}: ${item.failure ?? 'failed'}]`)
    .join(' ');

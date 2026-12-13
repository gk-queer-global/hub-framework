/** The result of one conformance case, reduced to what grading needs. */
export interface CaseOutcome {
  readonly file: string;
  readonly name: string;
  readonly passed: boolean;
  /** The first failing step and why, when the case failed. */
  readonly failure?: string;
}

/** The minimal shape of the conformance runner's report this class reads. */
export interface RunReportLike {
  readonly cases: readonly {
    readonly file: string;
    readonly name: string;
    readonly passed: boolean;
    readonly steps: readonly { readonly name: string; readonly passed: boolean; readonly mismatches: readonly { readonly path: string; readonly message: string }[] }[];
  }[];
}

/**
 * How one suite of conformance cases went (the hidden FAIL_TO_PASS cases or
 * the original PASS_TO_PASS cases). A suite that could not run (the build
 * failed, the server never started) counts every case as failed and says why.
 */
export class SuiteOutcome {
  readonly label: string;
  readonly cases: readonly CaseOutcome[];
  readonly notRunReason: string | undefined;

  private constructor(label: string, cases: readonly CaseOutcome[], notRunReason?: string) {
    this.label = label;
    this.cases = Object.freeze([...cases]);
    this.notRunReason = notRunReason;
  }

  static fromReport(label: string, report: RunReportLike): SuiteOutcome {
    return new SuiteOutcome(
      label,
      report.cases.map((result) => {
        const failedStep = result.steps.find((step) => !step.passed);
        const failure = failedStep
          ? `step "${failedStep.name}": ${failedStep.mismatches.map((mismatch) => `${mismatch.path}: ${mismatch.message}`).join('; ')}`
          : result.passed
            ? undefined
            : 'case did not run every step';
        return { file: result.file, name: result.name, passed: result.passed, ...(failure === undefined ? {} : { failure }) };
      }),
    );
  }

  /** Every listed case counts as failed because the suite could not run. */
  static notRun(label: string, caseFiles: readonly string[], reason: string): SuiteOutcome {
    return new SuiteOutcome(
      label,
      caseFiles.map((file) => ({ file, name: file, passed: false, failure: `not run: ${reason}` })),
      reason,
    );
  }

  get total(): number {
    return this.cases.length;
  }

  get passedCount(): number {
    return this.cases.filter((result) => result.passed).length;
  }

  get failedFiles(): string[] {
    return this.cases.filter((result) => !result.passed).map((result) => result.file);
  }

  /** True only when there was at least one case and every case passed. */
  get allPassed(): boolean {
    return this.cases.length > 0 && this.notRunReason === undefined && this.cases.every((result) => result.passed);
  }

  /** True when every case failed (used to prove hidden cases test something). */
  get allFailed(): boolean {
    return this.cases.length > 0 && this.cases.every((result) => !result.passed);
  }

  static fromJSON(json: unknown): SuiteOutcome {
    const raw = json as { label: string; cases: CaseOutcome[]; notRunReason?: string };
    return new SuiteOutcome(raw.label, raw.cases, raw.notRunReason);
  }

  toJSON(): Record<string, unknown> {
    return {
      label: this.label,
      passed: this.passedCount,
      total: this.total,
      allPassed: this.allPassed,
      ...(this.notRunReason === undefined ? {} : { notRunReason: this.notRunReason }),
      cases: this.cases,
    };
  }
}

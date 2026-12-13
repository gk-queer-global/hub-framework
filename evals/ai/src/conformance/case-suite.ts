import { randomUUID } from 'node:crypto';
import { SuiteOutcome } from '../domain/suite-outcome.ts';
import { CaseLoader, type ConformanceCase, ConformanceRunner, FetchHttpClient, type HttpClient, type RunReport } from './runner-library.ts';

/**
 * A named, loaded set of conformance cases (the hidden cases of a task or
 * the original contract cases) that can be run against a server.
 */
export class CaseSuite {
  readonly label: string;
  readonly directory: string;
  readonly cases: readonly ConformanceCase[];

  private constructor(label: string, directory: string, cases: readonly ConformanceCase[]) {
    this.label = label;
    this.directory = directory;
    this.cases = Object.freeze([...cases]);
  }

  static async load(label: string, directory: string): Promise<CaseSuite> {
    const cases = await new CaseLoader().loadDirectory(directory);
    if (cases.length === 0) throw new Error(`${directory} holds no case files`);
    return new CaseSuite(label, directory, cases);
  }

  get files(): string[] {
    return this.cases.map((item) => item.file);
  }

  /** Runs every case in file order against `baseUrl`; one run id is shared so CASE_IDs stay unique. */
  async run(baseUrl: string, adminToken: string, client: HttpClient = new FetchHttpClient()): Promise<{ outcome: SuiteOutcome; report: RunReport }> {
    const runner = new ConformanceRunner(client, { baseUrl, adminToken, environment: {}, runId: `${this.label.slice(0, 1)}${randomUUID().slice(0, 7)}` });
    const report = await runner.run(this.cases);
    return { outcome: SuiteOutcome.fromReport(this.label, report), report };
  }

  notRun(reason: string): SuiteOutcome {
    return SuiteOutcome.notRun(this.label, this.files, reason);
  }
}

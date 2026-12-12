import { randomUUID } from 'node:crypto';
import type { HttpClient } from './http-client.ts';
import { DotPath } from './json-path.ts';
import { SubsetMatcher } from './matcher.ts';
import type { CaseResult, ConformanceCase, Mismatch, RunReport, Step, StepResult } from './model.ts';
import { TemplateResolver } from './template.ts';

export interface RunnerOptions {
  readonly baseUrl: string;
  readonly adminToken: string;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly runId?: string;
}

/** Runs cases in order against one server; each case gets its own saved values. */
export class ConformanceRunner {
  readonly #client: HttpClient;
  readonly #options: RunnerOptions;
  readonly #matcher: SubsetMatcher;
  readonly #runId: string;

  constructor(client: HttpClient, options: RunnerOptions, matcher = new SubsetMatcher()) {
    if (options.adminToken === '') throw new Error('admin token must not be empty');
    this.#client = client;
    this.#options = options;
    this.#matcher = matcher;
    this.#runId = options.runId ?? randomUUID().slice(0, 8);
  }

  async run(cases: readonly ConformanceCase[]): Promise<RunReport> {
    const started = performance.now();
    const startedAt = new Date().toISOString();
    const results: CaseResult[] = [];
    for (const [index, conformanceCase] of cases.entries()) results.push(await this.runCase(conformanceCase, index));
    const passed = results.filter((result) => result.passed).length;
    return {
      baseUrl: this.#options.baseUrl,
      runId: this.#runId,
      startedAt,
      durationMs: performance.now() - started,
      passed,
      failed: results.length - passed,
      cases: results,
    };
  }

  async runCase(conformanceCase: ConformanceCase, index = 0): Promise<CaseResult> {
    const templates = new TemplateResolver({
      ...this.#options.environment,
      RUN_ID: this.#runId,
      CASE_ID: `${this.#runId}c${index + 1}`,
    });
    const steps: StepResult[] = [];
    for (const step of conformanceCase.steps) {
      const result = await this.#runStep(step, templates);
      steps.push(result);
      if (!result.passed) break; // later steps depend on earlier ones
    }
    const passed = steps.length === conformanceCase.steps.length && steps.every((step) => step.passed);
    return { name: conformanceCase.name, file: conformanceCase.file, passed, steps };
  }

  async #runStep(step: Step, templates: TemplateResolver): Promise<StepResult> {
    try {
      const request = templates.resolve(step.request);
      const headers: Record<string, string> = { Accept: 'application/json', ...request.headers };
      let body: string | undefined = request.body;
      if (request.json !== undefined) {
        body = JSON.stringify(request.json);
        headers['Content-Type'] ??= 'application/json';
      }
      if (request.auth === 'admin') headers.Authorization = `Bearer ${this.#options.adminToken}`;
      if (request.auth === 'wrong') headers.Authorization = `Bearer wrong-${this.#options.adminToken}`;
      const response = await this.#client.send({
        method: request.method,
        url: new URL(request.path, this.#options.baseUrl).toString(),
        headers,
        body,
      });
      const mismatches: Mismatch[] = [];
      if (response.status !== step.expect.status) {
        mismatches.push({ path: 'status', message: `expected ${step.expect.status}, got ${response.status}: ${response.text.slice(0, 300)}` });
      }
      if (step.expect.json !== undefined) {
        mismatches.push(...this.#matcher.match(templates.resolve(step.expect.json), response.json));
      }
      if (mismatches.length === 0 && step.save) {
        for (const [name, path] of Object.entries(step.save)) templates.save(name, new DotPath(path).read(response.json));
      }
      return { name: step.name, passed: mismatches.length === 0, status: response.status, latencyMs: response.latencyMs, mismatches };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { name: step.name, passed: false, status: null, latencyMs: 0, mismatches: [{ path: 'step', message }] };
    }
  }
}

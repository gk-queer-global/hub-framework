/** Domain types for conformance cases, as written in the YAML files. */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** How a request authenticates: `admin` adds the real admin token, `wrong` adds a bad one. */
export type AuthMode = 'none' | 'admin' | 'wrong';

export interface RequestSpec {
  readonly method: HttpMethod;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  readonly body?: string;
  readonly auth?: AuthMode;
}

export interface Expectation {
  readonly status: number;
  readonly json?: unknown;
}

export interface Step {
  readonly name: string;
  readonly request: RequestSpec;
  readonly expect: Expectation;
  /** Name to save mapped to a dot path in the response body. */
  readonly save?: Readonly<Record<string, string>>;
}

export interface ConformanceCase {
  readonly name: string;
  readonly file: string;
  readonly steps: readonly Step[];
}

export interface Mismatch {
  readonly path: string;
  readonly message: string;
}

export interface StepResult {
  readonly name: string;
  readonly passed: boolean;
  readonly status: number | null;
  readonly latencyMs: number;
  readonly mismatches: readonly Mismatch[];
}

export interface CaseResult {
  readonly name: string;
  readonly file: string;
  readonly passed: boolean;
  readonly steps: readonly StepResult[];
}

export interface RunReport {
  readonly baseUrl: string;
  readonly runId: string;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly passed: number;
  readonly failed: number;
  readonly cases: readonly CaseResult[];
}

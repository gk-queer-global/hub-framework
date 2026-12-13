import type { FixtureSpecInit } from '../fixture/fixture.ts';

export interface LoadSettings {
  readonly warmupSeconds: number;
  readonly durationSeconds: number;
  readonly repetitions: number;
  /** Closed-model connections for max-throughput runs. */
  readonly connections: number;
  /** Connection cap for fixed-rate runs. */
  readonly fixedRateConnections: number;
  readonly readRatePerSecond: number;
  readonly writeRatePerSecond: number;
  /** Page size pinned on list and search requests (stacks differ in their default). */
  readonly listLimit: number;
}

export interface EvaluationSettings {
  readonly profile: string;
  readonly load: LoadSettings;
  readonly fixture: FixtureSpecInit;
  readonly coldStartRuns: number;
  readonly setupRuns: number;
  readonly resourceUse: { readonly idleSeconds: number; readonly loadSeconds: number; readonly sampleIntervalMs: number };
  /** Conformance cases directory. */
  readonly casesDir: string;
  /** Semgrep rule sources (paths or registry names) for the security scan. */
  readonly semgrepConfigs: readonly string[];
  /** Environment for setup-time runs; ${SETUP_DIR} is the run's empty directory. */
  readonly setupEnvironment: Readonly<Record<string, string>>;
}

const casesDir = new URL('../../../../conformance/cases', import.meta.url).pathname;

const ISOLATED_CACHES = {
  GOPATH: '${SETUP_DIR}/.cache/gopath',
  GOMODCACHE: '${SETUP_DIR}/.cache/gomod',
  GOCACHE: '${SETUP_DIR}/.cache/gobuild',
  npm_config_cache: '${SETUP_DIR}/.cache/npm',
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  CI: 'true',
};

/** Named settings bundles; `full` is the one results are reported from. */
export const PROFILES: Readonly<Record<string, EvaluationSettings>> = {
  full: {
    profile: 'full',
    load: { warmupSeconds: 3, durationSeconds: 10, repetitions: 3, connections: 32, fixedRateConnections: 64, readRatePerSecond: 200, writeRatePerSecond: 50, listLimit: 50 },
    fixture: { approved: 500, pending: 50, seed: 20261213, searchEvery: 10 },
    coldStartRuns: 10,
    setupRuns: 3,
    resourceUse: { idleSeconds: 3, loadSeconds: 15, sampleIntervalMs: 200 },
    casesDir,
    semgrepConfigs: [],
    setupEnvironment: ISOLATED_CACHES,
  },
  smoke: {
    profile: 'smoke',
    load: { warmupSeconds: 0.5, durationSeconds: 1, repetitions: 1, connections: 4, fixedRateConnections: 8, readRatePerSecond: 50, writeRatePerSecond: 20, listLimit: 50 },
    fixture: { approved: 20, pending: 5, seed: 7, searchEvery: 5 },
    coldStartRuns: 2,
    setupRuns: 1,
    resourceUse: { idleSeconds: 0.5, loadSeconds: 1, sampleIntervalMs: 100 },
    casesDir,
    semgrepConfigs: [],
    setupEnvironment: ISOLATED_CACHES,
  },
};

export function settingsFor(profile: string, overrides: Partial<EvaluationSettings> = {}): EvaluationSettings {
  const base = PROFILES[profile];
  if (!base) throw new Error(`unknown profile ${profile}; known: ${Object.keys(PROFILES).join(', ')}`);
  return { ...base, ...overrides };
}

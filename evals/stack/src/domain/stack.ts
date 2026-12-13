/**
 * The description of one implementation of the app under evaluation. Built by
 * StackConfigLoader from a YAML file; every measurement reads only this.
 */

/** A shell command (run with `sh -c`). */
export interface CommandSpec {
  readonly name: string;
  readonly cwd: string;
  readonly run: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
}

/** A long-running server process. */
export interface ServerSpec {
  readonly cwd: string;
  readonly run: string;
  readonly env: Readonly<Record<string, string>>;
  readonly baseUrl: string;
  readonly healthPath: string;
  readonly readyTimeoutMs: number;
}

/** Names a process of the server tree by its kernel command name (/proc/<pid>/comm). */
export interface ProcessRole {
  readonly label: string;
  readonly comm: string;
}

export interface PageRouteSpec {
  readonly path: string;
  readonly label: string;
  /** Present when the page is served by a separate process (for example a static file server). */
  readonly server?: ServerSpec;
}

export type SizeArtifactKind = 'file' | 'gzip-file' | 'gzip-glob';

export interface SizeArtifact {
  readonly key: string;
  readonly label: string;
  readonly kind: SizeArtifactKind;
  /** File path (file, gzip-file) or base directory (gzip-glob). */
  readonly path: string;
  /** Glob patterns relative to `path` (gzip-glob only). */
  readonly include: readonly string[];
  readonly prepare: readonly CommandSpec[];
}

export type CodeCategory = 'source' | 'tests' | 'config';

export interface SourceRoot {
  /** Short name for this part of the code (for example "app" or "library"). */
  readonly label: string;
  readonly root: string;
  readonly categories: Readonly<Record<CodeCategory, readonly string[]>>;
  readonly exclude: readonly string[];
}

export type DependencyManifestKind = 'go-module' | 'npm';

export interface DependencyManifest {
  readonly kind: DependencyManifestKind;
  readonly label: string;
  readonly path: string;
}

export interface ProductionPart {
  readonly name: string;
  readonly kind: string;
  readonly note: string;
}

export interface SecurityTarget {
  readonly scanner: string;
  readonly label: string;
  readonly paths: readonly string[];
}

export interface SetupPart {
  readonly label: string;
  readonly steps: readonly CommandSpec[];
  /** When present, the part ends at the first 200 from this server's health path. */
  readonly start?: ServerSpec;
}

export type TestLayer = 'typecheck' | 'unit' | 'integration' | 'e2e';

export interface TestSuiteSpec {
  readonly name: string;
  readonly layer: TestLayer;
  readonly command: CommandSpec;
  readonly parser: string;
}

/** A command whose output names a tool version, reported with the environment. */
export interface VersionProbeSpec {
  readonly tool: string;
  readonly cwd: string;
  readonly run: string;
}

export class StackUnderTest {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly adminToken: string;
  readonly server: ServerSpec;
  readonly build: readonly CommandSpec[];
  readonly reset: readonly CommandSpec[];
  readonly processRoles: readonly ProcessRole[];
  readonly pageRoute: PageRouteSpec | undefined;
  readonly size: readonly SizeArtifact[];
  readonly sourceRoots: readonly SourceRoot[];
  readonly dependencies: readonly DependencyManifest[];
  readonly productionParts: readonly ProductionPart[];
  readonly security: readonly SecurityTarget[];
  readonly setup: readonly SetupPart[];
  readonly testSuites: readonly TestSuiteSpec[];
  readonly versionProbes: readonly VersionProbeSpec[];
  readonly #annotations: Readonly<Record<string, readonly string[]>>;

  constructor(init: {
    id: string; name: string; description: string; adminToken: string; server: ServerSpec;
    build?: readonly CommandSpec[]; reset?: readonly CommandSpec[]; processRoles?: readonly ProcessRole[];
    pageRoute?: PageRouteSpec; size?: readonly SizeArtifact[]; sourceRoots?: readonly SourceRoot[];
    dependencies?: readonly DependencyManifest[]; productionParts?: readonly ProductionPart[];
    security?: readonly SecurityTarget[]; setup?: readonly SetupPart[]; testSuites?: readonly TestSuiteSpec[];
    annotations?: Readonly<Record<string, readonly string[]>>; versionProbes?: readonly VersionProbeSpec[];
  }) {
    if (!/^[A-Za-z0-9_-]+$/.test(init.id)) throw new Error(`stack id must be letters, digits, - or _: ${init.id}`);
    if (init.adminToken === '') throw new Error(`stack ${init.id}: admin token must not be empty`);
    this.id = init.id;
    this.name = init.name;
    this.description = init.description;
    this.adminToken = init.adminToken;
    this.server = init.server;
    this.build = init.build ?? [];
    this.reset = init.reset ?? [];
    this.processRoles = init.processRoles ?? [];
    this.pageRoute = init.pageRoute;
    this.size = init.size ?? [];
    this.sourceRoots = init.sourceRoots ?? [];
    this.dependencies = init.dependencies ?? [];
    this.productionParts = init.productionParts ?? [];
    this.security = init.security ?? [];
    this.setup = init.setup ?? [];
    this.testSuites = init.testSuites ?? [];
    this.#annotations = init.annotations ?? {};
    this.versionProbes = init.versionProbes ?? [];
  }

  /** Notes the stack's author attached to one measurement (for example a vendor's published claim). */
  annotations(measurementId: string): readonly string[] {
    return this.#annotations[measurementId] ?? [];
  }

  get baseUrl(): string {
    return this.server.baseUrl;
  }

  summary(): { id: string; name: string; description: string } {
    return { id: this.id, name: this.name, description: this.description };
  }
}

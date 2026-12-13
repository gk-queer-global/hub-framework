import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parse } from 'yaml';
import {
  type CodeCategory, type CommandSpec, type DependencyManifest, type PageRouteSpec, type ProcessRole, type ProductionPart,
  type SecurityTarget, type ServerSpec, type SetupPart, type SizeArtifact, type SourceRoot, StackUnderTest, type TestSuiteSpec,
} from '../domain/stack.ts';
import { ConfigReader } from './config-reader.ts';
import { TemplateString } from './template.ts';

/** Variables resolved only when a measurement runs (they name per-run paths). */
export const DEFERRED_VARIABLES: ReadonlySet<string> = new Set(['SETUP_DIR', 'REPORT_FILE', 'WORK_DIR']);

const DEFAULT_COMMAND_TIMEOUT_MS = 30 * 60_000;

/**
 * Reads a stack description (YAML). `${NAME}` is resolved from the
 * environment, then the file's own `variables` (defaults), then CONFIG_DIR
 * (the file's directory); see README "Adding a stack" for every field.
 */
export class StackConfigLoader {
  readonly #environment: Readonly<Record<string, string | undefined>>;

  constructor(environment: Readonly<Record<string, string | undefined>> = process.env) {
    this.#environment = environment;
  }

  async loadFile(file: string): Promise<StackUnderTest> {
    return this.parse(await readFile(file, 'utf8'), { CONFIG_DIR: dirname(file) }, file);
  }

  parse(text: string, extraVariables: Readonly<Record<string, string>> = {}, origin = 'stack'): StackUnderTest {
    const raw: unknown = parse(text);
    const rawVariables = (raw as { variables?: unknown } | null)?.variables;
    const variables: Record<string, string | undefined> = { ...this.#environment, ...extraVariables };
    if (rawVariables !== undefined) {
      const table = new ConfigReader(rawVariables, `${origin}.variables`, (value) => TemplateString.resolve(value, variables, DEFERRED_VARIABLES));
      // File variables are defaults: the environment wins, and later variables may use earlier ones.
      for (const name of table.keys()) if (this.#environment[name] === undefined) variables[name] = table.string(name);
    }
    const root = new ConfigReader(raw, origin, (value) => TemplateString.resolve(value, variables, DEFERRED_VARIABLES));
    return this.#stack(root);
  }

  #stack(r: ConfigReader): StackUnderTest {
    const page = r.optionalObject('pageRoute');
    const notes = r.optionalObject('annotations');
    return new StackUnderTest({
      id: r.string('id'),
      name: r.string('name'),
      description: r.optionalString('description', ''),
      adminToken: r.string('adminToken'),
      server: this.#server(r.object('server')),
      build: r.list('build').map((c) => this.#command(c)),
      reset: r.list('reset').map((c) => this.#command(c)),
      processRoles: r.list('processRoles').map((p): ProcessRole => ({ label: p.string('label'), comm: p.string('comm') })),
      pageRoute: page ? this.#page(page) : undefined,
      size: r.list('size').map((s) => this.#size(s)),
      sourceRoots: r.list('sourceRoots').map((s) => this.#sourceRoot(s)),
      dependencies: r.list('dependencies').map((d): DependencyManifest => ({
        kind: d.oneOf('kind', ['go-module', 'npm'] as const), label: d.optionalString('label', d.string('path')), path: d.string('path'),
      })),
      productionParts: r.list('productionParts').map((p): ProductionPart => ({ name: p.string('name'), kind: p.string('kind'), note: p.optionalString('note', '') })),
      security: r.list('security').map((s): SecurityTarget => ({ scanner: s.string('scanner'), label: s.optionalString('label', s.string('scanner')), paths: s.strings('paths') })),
      setup: r.list('setup').map((s): SetupPart => {
        const start = s.optionalObject('start');
        return { label: s.string('label'), steps: s.list('steps').map((c) => this.#command(c)), ...(start ? { start: this.#server(start) } : {}) };
      }),
      testSuites: r.list('testSuites').map((t): TestSuiteSpec => ({
        name: t.string('name'),
        layer: t.oneOf('layer', ['typecheck', 'unit', 'integration', 'e2e'] as const),
        command: this.#command(t),
        parser: t.optionalString('parser', 'exit-code'),
      })),
      versionProbes: r.list('versionProbes').map((v) => ({ tool: v.string('tool'), cwd: v.optionalString('cwd', '.'), run: v.string('run') })),
      annotations: notes ? Object.fromEntries(notes.keys().map((key) => [key, notes.strings(key)])) : {},
    });
  }

  #command(r: ConfigReader): CommandSpec {
    return {
      name: r.optionalString('name', r.string('run')),
      cwd: r.optionalString('cwd', '.'),
      run: r.string('run'),
      env: r.stringMap('env'),
      timeoutMs: r.number('timeoutMs', DEFAULT_COMMAND_TIMEOUT_MS),
    };
  }

  #server(r: ConfigReader): ServerSpec {
    const baseUrl = r.string('baseUrl').replace(/\/$/, '');
    try {
      new URL(baseUrl);
    } catch {
      throw new Error(`${r.path}.baseUrl: not a URL: ${baseUrl}`);
    }
    return {
      cwd: r.optionalString('cwd', '.'),
      run: r.string('run'),
      env: r.stringMap('env'),
      baseUrl,
      healthPath: r.optionalString('healthPath', '/health'),
      readyTimeoutMs: r.number('readyTimeoutMs', 120_000),
    };
  }

  #page(r: ConfigReader): PageRouteSpec {
    const server = r.optionalObject('server');
    return { path: r.string('path'), label: r.string('label'), ...(server ? { server: this.#server(server) } : {}) };
  }

  #size(r: ConfigReader): SizeArtifact {
    return {
      key: r.string('key'),
      label: r.string('label'),
      kind: r.oneOf('kind', ['file', 'gzip-file', 'gzip-glob'] as const),
      path: r.string('path'),
      include: r.strings('include'),
      prepare: r.list('prepare').map((c) => this.#command(c)),
    };
  }

  #sourceRoot(r: ConfigReader): SourceRoot {
    const categories = { source: r.strings('source'), tests: r.strings('tests'), config: r.strings('config') } satisfies Record<CodeCategory, string[]>;
    return { label: r.optionalString('label', r.string('root')), root: r.string('root'), categories, exclude: r.strings('exclude') };
  }
}

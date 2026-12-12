import { ConfigurationError } from '../core/errors.js';
import { parseHttpMethod, type HttpMethod } from '../core/http-method.js';
import type { LifecycleSpec } from '../domain/lifecycle.js';
import { SpecReader } from './spec-reader.js';

/** What a step does when it throws, mirroring the Go hub's `onError` values. */
export type StepErrorPolicy = 'ignore' | 'log' | 'fail';

/** Whether the request waits for a step. */
export type StepExecution = 'sync' | 'async';

/** One inbound or outbound workflow step as written in a descriptor. */
export interface StepSpec {
  readonly name: string;
  readonly type: string;
  readonly description?: string;
  readonly precedence: number;
  readonly execution: StepExecution;
  readonly onError: StepErrorPolicy;
  readonly mustFinish: boolean;
  readonly enabled: boolean;
  readonly config: Readonly<Record<string, unknown>>;
}

/** Where a handler's requests end up (the Go hub's `target`). */
export interface TargetSpec {
  readonly name: string;
  readonly type: string;
  readonly config: Readonly<Record<string, unknown>>;
}

/**
 * Steps and target for a set of HTTP methods. When two handlers list the same
 * method the later one wins, as in the Go hub (`Service.Methods[method] = handler`).
 */
export interface HandlerSpec {
  readonly methods: readonly HttpMethod[];
  readonly inbound: readonly StepSpec[];
  readonly outbound: readonly StepSpec[];
  readonly target: TargetSpec;
}

/** Which body fields queries can search and filter on. */
export interface QuerySpec {
  readonly search: readonly string[];
  readonly filters: readonly string[];
}

/**
 * A parsed `specType: Aggregate` document. The shape follows the Go hub's
 * aggregate YAML (see example/recipe-app/aggregates) and adds two optional
 * blocks the edge hub needs: `lifecycle` and `query`.
 */
export interface AggregateDescriptor {
  readonly apiVersion: string;
  readonly name: string;
  readonly apiName: string;
  readonly isPublic: boolean;
  readonly schemaName: string;
  readonly schemaVersion: string;
  readonly lifecycle: LifecycleSpec;
  readonly query: QuerySpec;
  readonly handlers: readonly HandlerSpec[];
}

const EXECUTION_CHOICES: Readonly<Record<string, StepExecution>> = {
  sync: 'sync',
  synchronous: 'sync',
  async: 'async',
  asynchronous: 'async',
};

const ERROR_POLICY_CHOICES: Readonly<Record<string, StepErrorPolicy>> = {
  ignore: 'ignore',
  log: 'log',
  logandignore: 'log',
  fail: 'fail',
  logandfail: 'fail',
};

/** Lifecycle used when a descriptor declares none: one public state, no transitions. */
export const DEFAULT_LIFECYCLE: LifecycleSpec = Object.freeze({
  initial: 'active',
  states: ['active'],
  public: ['active'],
  transitions: [],
});

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * Checks a parsed descriptor document and returns its typed form.
 * @throws ConfigurationError listing every problem found.
 */
export function parseAggregateDescriptor(document: unknown): AggregateDescriptor {
  const problems: string[] = [];
  const root = SpecReader.root(document, problems);
  const apiVersion = root.field('apiVersion').requiredString();
  const specType = root.field('specType').requiredString();
  if (specType && specType !== 'Aggregate') root.field('specType').report(`must be "Aggregate", got "${specType}"`);
  const spec = root.field('spec');
  if (!spec.isPresent) spec.report('is required');

  const descriptor: AggregateDescriptor = {
    apiVersion,
    name: spec.field('name').requiredString(),
    apiName: spec.field('apiName').requiredString(),
    isPublic: spec.field('isPublic').boolean(false),
    schemaName: spec.field('schemaName').requiredString(),
    schemaVersion: spec.field('schemaVersion').requiredString(),
    lifecycle: readLifecycle(spec.field('lifecycle')),
    query: readQuery(spec.field('query')),
    handlers: spec
      .field('handlers')
      .items()
      .map((handler) => readHandler(handler)),
  };
  if (descriptor.handlers.length === 0) spec.field('handlers').report('must list at least one handler');

  if (problems.length > 0) throw new ConfigurationError('invalid aggregate descriptor', problems);
  return descriptor;
}

function readLifecycle(reader: SpecReader): LifecycleSpec {
  if (!reader.isPresent) return DEFAULT_LIFECYCLE;
  return {
    initial: reader.field('initial').requiredString(),
    states: reader.field('states').stringList(),
    public: reader.field('public').stringList(),
    transitions: reader
      .field('transitions')
      .items()
      .map((transition) => ({
        name: transition.field('name').requiredString(),
        from: transition.field('from').stringList(),
        to: transition.field('to').requiredString(),
      })),
  };
}

function readQuery(reader: SpecReader): QuerySpec {
  const fieldList = (child: SpecReader): string[] =>
    child.items().flatMap((item) => {
      const name = item.string();
      if (name !== undefined && !FIELD_NAME.test(name)) {
        item.report(`"${name}" is not a plain field name`);
        return [];
      }
      return name === undefined ? [] : [name];
    });
  return { search: fieldList(reader.field('search')), filters: fieldList(reader.field('filters')) };
}

function readHandler(reader: SpecReader): HandlerSpec {
  const methods = reader
    .field('methods')
    .items()
    .flatMap((item) => {
      const text = item.string();
      if (text === undefined) return [];
      const method = parseHttpMethod(text);
      if (!method) item.report(`"${text}" is not an HTTP method`);
      return method ? [method] : [];
    });
  if (methods.length === 0) reader.field('methods').report('must list at least one method');
  const target = reader.field('target');
  if (!target.isPresent) target.report('is required');
  return {
    methods,
    inbound: reader.field('inbound').items().map(readStep),
    outbound: reader.field('outbound').items().map(readStep),
    target: {
      name: target.field('name').requiredString(),
      type: target.field('type').requiredString(),
      config: target.field('config').record(),
    },
  };
}

function readStep(reader: SpecReader): StepSpec {
  const description = reader.field('description').string();
  return {
    name: reader.field('name').requiredString(),
    type: reader.field('type').requiredString(),
    ...(description === undefined ? {} : { description }),
    precedence: reader.field('precedence').integer(0),
    execution: reader.field('executionType').choice(EXECUTION_CHOICES, 'sync'),
    onError: reader.field('onError').choice(ERROR_POLICY_CHOICES, 'fail'),
    mustFinish: reader.field('mustFinish').boolean(true),
    enabled: reader.field('enabled').boolean(true),
    config: reader.field('config').record(),
  };
}

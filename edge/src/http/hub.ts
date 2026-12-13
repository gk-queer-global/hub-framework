import type { Authenticator } from '../auth/admin-authenticator.js';
import { ConfigurationError, NotFoundError } from '../core/errors.js';
import { parseHttpMethod, type HttpMethod } from '../core/http-method.js';
import { ExecutionContextScheduler, RandomUuidGenerator, SystemClock, type BackgroundScheduler, type Clock, type IdGenerator } from '../core/ports.js';
import type { AggregateDescriptor } from '../descriptor/aggregate-descriptor.js';
import { AggregateDefinition } from '../domain/aggregate-definition.js';
import { ConsoleJsonLogger, type Logger } from '../logging/logger.js';
import type { RepositoryRegistry } from '../persistence/repository-registry.js';
import { AggregateService } from '../service/aggregate-service.js';
import { QueryParser } from '../service/query-parser.js';
import type { SchemaRegistry } from '../validation/schema-registry.js';
import { createBuiltinStepRegistry } from '../workflow/builtin/index.js';
import type { StepRegistry } from '../workflow/step-registry.js';
import { Workflow } from '../workflow/workflow.js';
import { AggregateEndpoint, type MethodWorkflows } from './aggregate-endpoint.js';
import { ErrorResponder } from './error-responder.js';
import { toJsonResponse, type HttpResult } from './http-result.js';
import { JsonBodyReader } from './json-body-reader.js';
import { GetOperation, ListOperation, OperationTable, SubmitOperation, TransitionOperation, type Operation } from './operations.js';
import { PathRouter } from './path-router.js';

/** Everything needed to assemble a hub. Only the first four are required. */
export interface HubOptions {
  readonly descriptors: readonly AggregateDescriptor[];
  readonly schemas: SchemaRegistry;
  readonly repositories: RepositoryRegistry;
  readonly authenticator: Authenticator;
  readonly steps?: StepRegistry;
  readonly logger?: Logger;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly scheduler?: BackgroundScheduler;
  readonly maxBodyBytes?: number;
  /** Path answered with `200 {"status":"ok"}`. Default `/health`. */
  readonly healthPath?: string;
}

interface Registered {
  readonly service: AggregateService;
  readonly endpoint: AggregateEndpoint;
}

/**
 * The edge hub: serves every registered aggregate at
 * `/<apiName>/<aggregateName>[/<id>[/<action>]]` plus a health path, and
 * exposes each aggregate's {@link AggregateService} for in-process callers
 * such as server-rendered pages. Build one per request or per isolate; it
 * holds no global state.
 */
export class Hub {
  readonly #router = new PathRouter();

  private constructor(
    private readonly registered: ReadonlyMap<string, Registered>,
    private readonly apiNames: ReadonlySet<string>,
    private readonly authenticator: Authenticator,
    private readonly errors: ErrorResponder,
    private readonly ids: IdGenerator,
    private readonly healthPath: string,
  ) {}

  /**
   * Assembles definitions, services, workflows and endpoints.
   * @throws ConfigurationError when a descriptor, schema, step type or target is wrong.
   */
  static create(options: HubOptions): Hub {
    const logger = options.logger ?? new ConsoleJsonLogger();
    const clock = options.clock ?? new SystemClock();
    const ids = options.ids ?? new RandomUuidGenerator();
    const steps = options.steps ?? createBuiltinStepRegistry();
    const dependencies = { logger, scheduler: options.scheduler ?? new ExecutionContextScheduler(undefined) };
    const errors = new ErrorResponder(logger);
    const bodies = new JsonBodyReader(options.maxBodyBytes);
    const registered = new Map<string, Registered>();

    for (const descriptor of options.descriptors) {
      const key = Hub.#key(descriptor.apiName, descriptor.name);
      if (registered.has(key)) throw new ConfigurationError(`aggregate ${key} is registered twice`);
      const definition = AggregateDefinition.create(descriptor, options.schemas);
      const service = new AggregateService(definition, options.repositories.create(definition.target), clock, ids);
      const candidates: Operation[] = [
        new SubmitOperation(service, bodies),
        new ListOperation(service, new QueryParser(definition)),
        new GetOperation(service),
        new TransitionOperation(service),
      ];
      const operations = new OperationTable();
      for (const operation of candidates) if (definition.methods.has(operation.method)) operations.add(operation);
      const workflows = new Map<HttpMethod, MethodWorkflows>();
      for (const [method, handler] of definition.handlers) {
        workflows.set(method, {
          inbound: Workflow.fromSpecs(handler.inbound, steps, dependencies),
          outbound: Workflow.fromSpecs(handler.outbound, steps, dependencies),
        });
      }
      registered.set(key, { service, endpoint: new AggregateEndpoint(operations, workflows, errors) });
    }

    return new Hub(
      registered,
      new Set(options.descriptors.map((descriptor) => descriptor.apiName.toLowerCase())),
      options.authenticator,
      errors,
      ids,
      options.healthPath ?? '/health',
    );
  }

  /** Whether this hub answers the URL (health path or a registered API name). */
  owns(url: URL): boolean {
    if (url.pathname === this.healthPath) return true;
    const first = url.pathname.split('/')[1];
    return first !== undefined && this.apiNames.has(first.toLowerCase());
  }

  /**
   * The use cases of one aggregate, for in-process callers.
   * @throws ConfigurationError when no such aggregate is registered.
   */
  service(apiName: string, aggregateName: string): AggregateService {
    const entry = this.registered.get(Hub.#key(apiName, aggregateName));
    if (!entry) throw new ConfigurationError(`aggregate ${apiName}/${aggregateName} is not registered`);
    return entry.service;
  }

  /** Answers a request this hub {@link owns}. Never throws. */
  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    return toJsonResponse(await this.#dispatch(request, url));
  }

  async #dispatch(request: Request, url: URL): Promise<HttpResult> {
    if (url.pathname === this.healthPath) return { status: 200, body: { status: 'ok' } };
    const route = this.#router.match(url.pathname);
    const entry = route ? this.registered.get(Hub.#key(route.apiName, route.serviceName)) : undefined;
    const method = parseHttpMethod(request.method);
    if (!route || !entry || !method) return this.errors.toResult(new NotFoundError());
    try {
      const principal = await this.authenticator.authenticate(request);
      return await entry.endpoint.handle({ request, url, method, route, principal, requestId: this.ids.next() });
    } catch (error) {
      return this.errors.toResult(error, { path: url.pathname });
    }
  }

  static #key(apiName: string, aggregateName: string): string {
    return `${apiName}/${aggregateName}`.toLowerCase();
  }
}

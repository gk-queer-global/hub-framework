import type { HttpMethod } from '../core/http-method.js';
import type { Principal } from '../domain/principal.js';
import type { AggregateService } from '../service/aggregate-service.js';
import type { QueryParser } from '../service/query-parser.js';
import type { HttpResult } from './http-result.js';
import type { JsonBodyReader } from './json-body-reader.js';
import type { RouteMatch, RouteShape } from './path-router.js';

/** What an operation gets for one request. */
export interface OperationContext {
  readonly request: Request;
  readonly url: URL;
  readonly route: RouteMatch;
  readonly principal: Principal;
}

/** One HTTP operation on an aggregate, such as "list" or "submit". */
export interface Operation {
  readonly shape: RouteShape;
  readonly method: HttpMethod;
  execute(context: OperationContext): Promise<HttpResult>;
}

/** `POST /<api>/<service>`: validate and store a submission. */
export class SubmitOperation implements Operation {
  readonly shape = 'collection';
  readonly method = 'POST';

  constructor(
    private readonly service: AggregateService,
    private readonly bodies: JsonBodyReader,
  ) {}

  async execute({ request }: OperationContext): Promise<HttpResult> {
    const record = await this.service.submit(await this.bodies.read(request));
    return { status: 201, body: record.toJSON() };
  }
}

/** `GET /<api>/<service>`: list records. */
export class ListOperation implements Operation {
  readonly shape = 'collection';
  readonly method = 'GET';

  constructor(
    private readonly service: AggregateService,
    private readonly parser: QueryParser,
  ) {}

  async execute({ url, principal }: OperationContext): Promise<HttpResult> {
    const page = await this.service.list(this.parser.parse(url.searchParams), principal);
    return { status: 200, body: { items: page.items.map((record) => record.toJSON()), total: page.total } };
  }
}

/** `GET /<api>/<service>/<id>`: read one record. */
export class GetOperation implements Operation {
  readonly shape = 'item';
  readonly method = 'GET';

  constructor(private readonly service: AggregateService) {}

  async execute({ route, principal }: OperationContext): Promise<HttpResult> {
    const record = await this.service.get(route.id as string, principal);
    return { status: 200, body: record.toJSON() };
  }
}

/** `POST /<api>/<service>/<id>/<action>`: run a lifecycle transition. */
export class TransitionOperation implements Operation {
  readonly shape = 'action';
  readonly method = 'POST';

  constructor(private readonly service: AggregateService) {}

  async execute({ route, principal }: OperationContext): Promise<HttpResult> {
    const record = await this.service.transition(route.id as string, route.action as string, principal);
    return { status: 200, body: record.toJSON() };
  }
}

/**
 * Operations indexed by path shape and method. A shape with operations but
 * not for the request's method answers 405 with an `Allow` header.
 */
export class OperationTable {
  readonly #byShape = new Map<RouteShape, Map<HttpMethod, Operation>>();

  add(operation: Operation): this {
    const methods = this.#byShape.get(operation.shape) ?? new Map<HttpMethod, Operation>();
    methods.set(operation.method, operation);
    this.#byShape.set(operation.shape, methods);
    return this;
  }

  find(shape: RouteShape, method: HttpMethod): Operation | undefined {
    return this.#byShape.get(shape)?.get(method);
  }

  /** Methods accepted for a shape, sorted. */
  allowed(shape: RouteShape): HttpMethod[] {
    return [...(this.#byShape.get(shape)?.keys() ?? [])].sort();
  }
}

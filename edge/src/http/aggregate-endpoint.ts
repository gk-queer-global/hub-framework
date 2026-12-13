import { MethodNotAllowedError, NotFoundError } from '../core/errors.js';
import type { HttpMethod } from '../core/http-method.js';
import type { Principal } from '../domain/principal.js';
import { Exchange } from '../workflow/exchange.js';
import type { Workflow } from '../workflow/workflow.js';
import type { ErrorResponder } from './error-responder.js';
import type { HttpResult } from './http-result.js';
import type { OperationTable } from './operations.js';
import type { RouteMatch } from './path-router.js';

/** Inbound and outbound steps of one HTTP method. */
export interface MethodWorkflows {
  readonly inbound: Workflow;
  readonly outbound: Workflow;
}

/**
 * Serves one aggregate under `/<api>/<service>`: finds the operation for the
 * path shape and method, runs inbound steps, the operation, then outbound
 * steps (which also see error responses, so loggers record 4xx codes).
 */
export class AggregateEndpoint {
  constructor(
    private readonly operations: OperationTable,
    private readonly workflows: ReadonlyMap<HttpMethod, MethodWorkflows>,
    private readonly errors: ErrorResponder,
  ) {}

  async handle(input: { request: Request; url: URL; method: HttpMethod; route: RouteMatch; principal: Principal; requestId: string }): Promise<HttpResult> {
    const { request, url, method, route, principal, requestId } = input;
    const operation = this.operations.find(route.shape, method);
    if (!operation) {
      const allowed = this.operations.allowed(route.shape);
      return this.errors.toResult(allowed.length > 0 ? new MethodNotAllowedError(allowed) : new NotFoundError());
    }
    const workflows = this.workflows.get(method);
    const exchange = new Exchange(requestId, method, url, request.headers, principal, route);
    const context = { requestId, method, path: url.pathname };
    let result: HttpResult;
    try {
      await workflows?.inbound.apply(exchange);
      result = await operation.execute({ request, url, route, principal });
    } catch (error) {
      result = this.errors.toResult(error, context);
    }
    exchange.response = { status: result.status, body: result.body };
    try {
      await workflows?.outbound.apply(exchange);
    } catch (error) {
      result = this.errors.toResult(error, context);
    }
    return result;
  }
}

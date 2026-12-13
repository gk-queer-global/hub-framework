/**
 * `@queerglobal/hub-edge`: the hub on Cloudflare Workers.
 *
 * Entry points: this module (runtime, Workers-safe), `./d1` (D1 adapter),
 * `./yaml` (YAML descriptor parsing) and `./vite` (build-time descriptor
 * loading).
 */
export {
  ConcurrentModificationError,
  ConfigurationError,
  HubError,
  InvalidTransitionError,
  MethodNotAllowedError,
  NotFoundError,
  PayloadTooLargeError,
  StepFailedError,
  UnauthorizedError,
  ValidationError,
  type ValidationIssue,
} from './core/errors.js';
export { HTTP_METHODS, parseHttpMethod, type HttpMethod } from './core/http-method.js';
export { ExecutionContextScheduler, RandomUuidGenerator, SystemClock, type BackgroundScheduler, type Clock, type IdGenerator } from './core/ports.js';

export {
  DEFAULT_LIFECYCLE,
  parseAggregateDescriptor,
  type AggregateDescriptor,
  type HandlerSpec,
  type QuerySpec,
  type StepErrorPolicy,
  type StepExecution,
  type StepSpec,
  type TargetSpec,
} from './descriptor/aggregate-descriptor.js';

export { AggregateDefinition } from './domain/aggregate-definition.js';
export { AggregateRecord, type AggregateBody, type AggregateRecordJson, type AggregateRecordState } from './domain/aggregate-record.js';
export { Lifecycle, Transition, type LifecycleSpec } from './domain/lifecycle.js';
export { ListQuery, type Page } from './domain/list-query.js';
export { Principal } from './domain/principal.js';
export { SearchProjection } from './domain/search-projection.js';

export { CfWorkerSchemaValidator, CfWorkerSchemaValidatorFactory } from './validation/cfworker-schema-validator.js';
export { SchemaRegistry } from './validation/schema-registry.js';
export type { SchemaValidator, SchemaValidatorFactory, ValidationResult } from './validation/schema-validator.js';

export { Exchange, type ExchangeResponse } from './workflow/exchange.js';
export { StepRegistry } from './workflow/step-registry.js';
export { renderTemplate } from './workflow/template.js';
export { Workflow } from './workflow/workflow.js';
export type { StepDependencies, StepFactory, WorkflowStep } from './workflow/workflow-step.js';
export { createBuiltinStepRegistry, LogWriterStep, NoopStep } from './workflow/builtin/index.js';

export type { AggregateRepository, RepositoryFactory } from './persistence/aggregate-repository.js';
export { RepositoryRegistry } from './persistence/repository-registry.js';
export { MemoryAggregateRepository } from './persistence/memory/memory-aggregate-repository.js';

export { BearerTokenAuthenticator, type Authenticator } from './auth/admin-authenticator.js';
export { constantTimeEqual } from './auth/constant-time.js';

export { AccessPolicy } from './service/access-policy.js';
export { AggregateService } from './service/aggregate-service.js';
export { QueryParser } from './service/query-parser.js';

export { AggregateEndpoint, type MethodWorkflows } from './http/aggregate-endpoint.js';
export { ErrorResponder } from './http/error-responder.js';
export { Hub, type HubOptions } from './http/hub.js';
export { toJsonResponse, type HttpResult } from './http/http-result.js';
export { JsonBodyReader } from './http/json-body-reader.js';
export { GetOperation, ListOperation, OperationTable, SubmitOperation, TransitionOperation, type Operation, type OperationContext } from './http/operations.js';
export { PathRouter, type RouteMatch, type RouteShape } from './http/path-router.js';

export { ConsoleJsonLogger, LOG_LEVELS, MemoryLogger, NullLogger, parseLogLevel, type LogFields, type Logger, type LogLevel } from './logging/logger.js';

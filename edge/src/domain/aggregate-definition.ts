import { ConfigurationError } from '../core/errors.js';
import type { HttpMethod } from '../core/http-method.js';
import type { AggregateDescriptor, HandlerSpec } from '../descriptor/aggregate-descriptor.js';
import type { SchemaRegistry } from '../validation/schema-registry.js';
import type { SchemaValidator } from '../validation/schema-validator.js';
import { Lifecycle } from './lifecycle.js';
import { SearchProjection } from './search-projection.js';

/**
 * Everything the hub knows about one aggregate, assembled from its
 * descriptor and its schema: names, lifecycle, query capabilities,
 * handlers per HTTP method and the validator for submissions.
 */
export class AggregateDefinition {
  readonly lifecycle: Lifecycle;
  readonly search: SearchProjection;
  readonly filterFields: ReadonlySet<string>;
  readonly handlers: ReadonlyMap<HttpMethod, HandlerSpec>;

  private constructor(
    readonly descriptor: AggregateDescriptor,
    readonly validator: SchemaValidator,
  ) {
    this.lifecycle = Lifecycle.fromSpec(descriptor.lifecycle);
    this.search = new SearchProjection(descriptor.query.search);
    this.filterFields = new Set(descriptor.query.filters);
    const handlers = new Map<HttpMethod, HandlerSpec>();
    for (const handler of descriptor.handlers) for (const method of handler.methods) handlers.set(method, handler);
    this.handlers = handlers;
  }

  /**
   * Builds the definition and checks it against its schema: the schema must
   * be registered, and every search or filter field must be a schema property.
   */
  static create(descriptor: AggregateDescriptor, schemas: SchemaRegistry): AggregateDefinition {
    const schema = schemas.schema(descriptor.schemaName, descriptor.schemaVersion);
    const properties = new Set(Object.keys((schema['properties'] as Record<string, unknown> | undefined) ?? {}));
    const problems = [...descriptor.query.search, ...descriptor.query.filters]
      .filter((field) => !properties.has(field))
      .map((field) => `query field "${field}" is not a property of schema ${descriptor.schemaName}@${descriptor.schemaVersion}`);
    const targets = new Set(descriptor.handlers.map((handler) => `${handler.target.type}:${handler.target.name}`));
    if (targets.size > 1) problems.push(`all handlers of one aggregate must share one target; found ${[...targets].join(', ')}`);
    if (problems.length > 0) throw new ConfigurationError(`invalid aggregate "${descriptor.name}"`, problems);
    return new AggregateDefinition(descriptor, schemas.validator(descriptor.schemaName, descriptor.schemaVersion));
  }

  get name(): string {
    return this.descriptor.name;
  }

  get apiName(): string {
    return this.descriptor.apiName;
  }

  get schemaVersion(): string {
    return this.descriptor.schemaVersion;
  }

  /** The target shared by every handler. */
  get target(): HandlerSpec['target'] {
    return (this.descriptor.handlers[0] as HandlerSpec).target;
  }

  /** HTTP methods some handler accepts. */
  get methods(): ReadonlySet<HttpMethod> {
    return new Set(this.handlers.keys());
  }
}

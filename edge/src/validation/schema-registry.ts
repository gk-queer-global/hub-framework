import { ConfigurationError } from '../core/errors.js';
import type { SchemaValidator, SchemaValidatorFactory } from './schema-validator.js';

/**
 * Named, versioned JSON Schemas, like the Go hub's `specType: Schemas`
 * document. Aggregate descriptors point at an entry by `schemaName` and
 * `schemaVersion`.
 */
export class SchemaRegistry {
  readonly #schemas = new Map<string, Readonly<Record<string, unknown>>>();

  constructor(private readonly factory: SchemaValidatorFactory) {}

  /** Adds a schema. Registering the same name and version twice is an error. */
  register(name: string, version: string, schema: Readonly<Record<string, unknown>>): this {
    const key = SchemaRegistry.#key(name, version);
    if (this.#schemas.has(key)) throw new ConfigurationError(`schema ${name}@${version} is registered twice`);
    this.#schemas.set(key, schema);
    return this;
  }

  has(name: string, version: string): boolean {
    return this.#schemas.has(SchemaRegistry.#key(name, version));
  }

  /** The schema document. */
  schema(name: string, version: string): Readonly<Record<string, unknown>> {
    const schema = this.#schemas.get(SchemaRegistry.#key(name, version));
    if (!schema) throw new ConfigurationError(`schema ${name}@${version} is not registered`);
    return schema;
  }

  /** A validator for the schema. */
  validator(name: string, version: string): SchemaValidator {
    return this.factory.create(this.schema(name, version));
  }

  static #key(name: string, version: string): string {
    return `${name}@${version}`;
  }
}

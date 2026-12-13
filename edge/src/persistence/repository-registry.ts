import { ConfigurationError } from '../core/errors.js';
import type { TargetSpec } from '../descriptor/aggregate-descriptor.js';
import type { AggregateRepository, RepositoryFactory } from './aggregate-repository.js';

/**
 * Maps a descriptor target `type` (for example `D1`) to the factory that
 * builds its repository, the edge counterpart of the Go hub's target
 * registration.
 */
export class RepositoryRegistry {
  readonly #factories = new Map<string, RepositoryFactory>();

  /** Adds a target type. Type names are matched case-insensitively. */
  register(type: string, factory: RepositoryFactory): this {
    const key = type.toLowerCase();
    if (this.#factories.has(key)) throw new ConfigurationError(`target type ${type} is registered twice`);
    this.#factories.set(key, factory);
    return this;
  }

  /** Builds the repository for a target. */
  create(target: TargetSpec): AggregateRepository {
    const factory = this.#factories.get(target.type.toLowerCase());
    if (!factory) throw new ConfigurationError(`target "${target.name}" has unknown type "${target.type}"`, [`known types: ${[...this.#factories.keys()].join(', ')}`]);
    return factory(target);
  }
}

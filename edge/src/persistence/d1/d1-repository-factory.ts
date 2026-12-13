import { ConfigurationError } from '../../core/errors.js';
import type { RepositoryFactory } from '../aggregate-repository.js';
import { D1AggregateRepository } from './d1-aggregate-repository.js';
import type { D1DatabaseLike } from './d1-database.js';

/**
 * A {@link RepositoryFactory} for targets of type `D1`. The target config
 * names the binding and the table:
 *
 * ```yaml
 * target: { name: persistResource, type: D1, config: { binding: DB, table: resource } }
 * ```
 *
 * `bindings` is the Worker `env` (or any object holding the databases).
 */
export function d1RepositoryFactory(bindings: Readonly<Record<string, unknown>>): RepositoryFactory {
  return (target) => {
    const bindingName = target.config['binding'];
    const table = target.config['table'];
    if (typeof bindingName !== 'string' || typeof table !== 'string') {
      throw new ConfigurationError(`target "${target.name}" needs config.binding and config.table`);
    }
    const db = bindings[bindingName] as D1DatabaseLike | undefined;
    if (!db || typeof db.prepare !== 'function') throw new ConfigurationError(`D1 binding "${bindingName}" is not available`);
    return new D1AggregateRepository(db, table);
  };
}

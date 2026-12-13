import { UnauthorizedError } from '../core/errors.js';
import type { AggregateRecord } from '../domain/aggregate-record.js';
import type { Lifecycle } from '../domain/lifecycle.js';
import type { Principal } from '../domain/principal.js';

/**
 * Who may see and change what: anyone sees records in public states;
 * only admins see other states and run transitions.
 */
export class AccessPolicy {
  constructor(private readonly lifecycle: Lifecycle) {}

  /** Whether the principal may know this record exists. */
  canView(principal: Principal, record: AggregateRecord): boolean {
    return principal.isAdmin || this.lifecycle.isPublic(record.status);
  }

  /** @throws UnauthorizedError unless the principal may list records in `status`. */
  assertCanList(principal: Principal, status: string): void {
    if (!principal.isAdmin && !this.lifecycle.isPublic(status)) throw new UnauthorizedError();
  }

  /** @throws UnauthorizedError unless the principal may run transitions. */
  assertCanTransition(principal: Principal): void {
    if (!principal.isAdmin) throw new UnauthorizedError();
  }
}

import { ConcurrentModificationError, NotFoundError, ValidationError } from '../core/errors.js';
import type { Clock, IdGenerator } from '../core/ports.js';
import type { AggregateDefinition } from '../domain/aggregate-definition.js';
import { AggregateRecord, type AggregateBody } from '../domain/aggregate-record.js';
import type { ListQuery, Page } from '../domain/list-query.js';
import type { Principal } from '../domain/principal.js';
import type { AggregateRepository } from '../persistence/aggregate-repository.js';
import { AccessPolicy } from './access-policy.js';

/** How often a transition re-reads and retries after losing an optimistic-lock race. */
const TRANSITION_ATTEMPTS = 3;

/**
 * The use cases of one aggregate: submit, read, list and transition. HTTP
 * handlers and server-rendered pages both call this class, so validation,
 * visibility and state rules live in one place.
 */
export class AggregateService {
  readonly #access: AccessPolicy;

  constructor(
    readonly definition: AggregateDefinition,
    private readonly repository: AggregateRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {
    this.#access = new AccessPolicy(definition.lifecycle);
  }

  /**
   * Validates a submission against the schema and stores it in the
   * lifecycle's initial state.
   * @throws ValidationError when the submission breaks the schema.
   */
  async submit(input: unknown): Promise<AggregateRecord> {
    const result = this.definition.validator.validate(input);
    if (!result.valid) throw new ValidationError(result.issues);
    const body = input as AggregateBody;
    const record = AggregateRecord.create({
      id: this.ids.next(),
      aggregate: this.definition.name,
      status: this.definition.lifecycle.initial,
      body,
      schemaVersion: this.definition.schemaVersion,
      now: this.clock.now(),
    });
    await this.repository.insert(record, this.definition.search.project(body));
    return record;
  }

  /**
   * The record, if the principal may see it.
   * @throws NotFoundError when it does not exist or is hidden from the principal.
   */
  async get(id: string, principal: Principal): Promise<AggregateRecord> {
    const record = await this.repository.findById(id);
    if (!record || !this.#access.canView(principal, record)) throw new NotFoundError();
    return record;
  }

  /**
   * Records matching the query.
   * @throws UnauthorizedError when a non-admin asks for a non-public state.
   * @throws ValidationError when the state does not exist.
   */
  async list(query: ListQuery, principal: Principal): Promise<Page> {
    this.#access.assertCanList(principal, query.status);
    if (!this.definition.lifecycle.hasState(query.status)) {
      throw ValidationError.single('/status', 'enum', `status must be one of: ${[...this.definition.lifecycle.states].join(', ')}.`);
    }
    return this.repository.list(query);
  }

  /**
   * Runs a lifecycle transition such as `approve`.
   * @throws UnauthorizedError unless the principal is an admin.
   * @throws NotFoundError when the record or the action does not exist.
   * @throws InvalidTransitionError when the record's state does not allow it.
   */
  async transition(id: string, action: string, principal: Principal): Promise<AggregateRecord> {
    this.#access.assertCanTransition(principal);
    if (!this.definition.lifecycle.transition(action)) throw new NotFoundError(`unknown action ${action}`);
    for (let attempt = 0; attempt < TRANSITION_ATTEMPTS; attempt += 1) {
      const current = await this.repository.findById(id);
      if (!current) throw new NotFoundError();
      const next = current.withStatus(this.definition.lifecycle.next(current.status, action), this.clock.now());
      if (await this.repository.replace(next, this.definition.search.project(next.body), current.version)) return next;
    }
    throw new ConcurrentModificationError(id);
  }
}

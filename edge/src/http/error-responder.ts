import {
  ConcurrentModificationError,
  HubError,
  InvalidTransitionError,
  MethodNotAllowedError,
  NotFoundError,
  PayloadTooLargeError,
  StepFailedError,
  UnauthorizedError,
  ValidationError,
} from '../core/errors.js';
import type { Logger } from '../logging/logger.js';
import type { HttpResult } from './http-result.js';

type HubErrorClass<E extends HubError> = abstract new (...args: never[]) => E;

interface Mapping<E extends HubError> {
  readonly type: HubErrorClass<E>;
  readonly status: number;
  readonly body?: (error: E) => Readonly<Record<string, unknown>>;
  readonly headers?: (error: E) => Readonly<Record<string, string>>;
}

const mapping = <E extends HubError>(entry: Mapping<E>): Mapping<HubError> => entry as unknown as Mapping<HubError>;

/**
 * The one place where errors become HTTP status codes and bodies. Bodies are
 * `{"error": "<code>"}` (plus `details` for validation); messages and stack
 * traces of unexpected errors are logged, never sent.
 */
export class ErrorResponder {
  static readonly MAPPINGS: readonly Mapping<HubError>[] = [
    mapping({ type: ValidationError, status: 400, body: (error) => ({ error: error.code, details: error.issues }) }),
    mapping({ type: UnauthorizedError, status: 401, headers: () => ({ 'WWW-Authenticate': 'Bearer realm="hub"' }) }),
    mapping({ type: NotFoundError, status: 404 }),
    mapping({ type: MethodNotAllowedError, status: 405, headers: (error) => ({ Allow: error.allowed.join(', ') }) }),
    mapping({ type: InvalidTransitionError, status: 409 }),
    mapping({ type: ConcurrentModificationError, status: 409 }),
    mapping({ type: PayloadTooLargeError, status: 413 }),
    mapping({ type: StepFailedError, status: 500 }),
  ];

  constructor(private readonly logger: Logger) {}

  /** The result to send for `error`. */
  toResult(error: unknown, context: Readonly<Record<string, unknown>> = {}): HttpResult {
    if (error instanceof HubError) {
      const entry = ErrorResponder.MAPPINGS.find((candidate) => error instanceof candidate.type);
      if (entry) {
        if (entry.status >= 500) this.#logUnexpected(error, context);
        return {
          status: entry.status,
          body: entry.body ? entry.body(error) : { error: error.code },
          ...(entry.headers ? { headers: entry.headers(error) } : {}),
        };
      }
    }
    this.#logUnexpected(error, context);
    return { status: 500, body: { error: 'internal' } };
  }

  #logUnexpected(error: unknown, context: Readonly<Record<string, unknown>>): void {
    this.logger.log('ERROR', 'request failed', {
      ...context,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      cause: error instanceof Error && error.cause instanceof Error ? error.cause.message : undefined,
      stack: error instanceof Error ? error.stack : undefined,
    });
  }
}

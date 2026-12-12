/**
 * Typed errors of the hub. Every failure a caller can cause is one of these
 * classes; {@link ../http/error-responder.ts} maps them to HTTP status codes
 * in one place, so handlers never pick status codes themselves.
 */

/** One problem found while checking a submission or a query. */
export interface ValidationIssue {
  /** JSON Pointer to the offending value ("" for the whole document). */
  readonly path: string;
  /** The rule that failed, such as `minLength`, `required` or `json`. */
  readonly keyword: string;
  /** A sentence a person can read. */
  readonly message: string;
}

/** Base class of every error the hub turns into an HTTP response. */
export abstract class HubError extends Error {
  /** Short machine-readable code sent as `{"error": code}`. */
  abstract readonly code: string;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The input breaks the schema or the query rules. */
export class ValidationError extends HubError {
  readonly code = 'validation';

  constructor(readonly issues: readonly ValidationIssue[]) {
    super(issues.map((issue) => `${issue.path || '/'}: ${issue.message}`).join('; ') || 'validation failed');
  }

  /** Builds an error with a single issue. */
  static single(path: string, keyword: string, message: string): ValidationError {
    return new ValidationError([{ path, keyword, message }]);
  }
}

/** The request needs an admin and the caller did not prove they are one. */
export class UnauthorizedError extends HubError {
  readonly code = 'unauthorized';

  constructor(message = 'admin credentials required') {
    super(message);
  }
}

/** The record does not exist, or the caller may not know that it exists. */
export class NotFoundError extends HubError {
  readonly code = 'not_found';

  constructor(message = 'not found') {
    super(message);
  }
}

/** The path exists but does not accept this HTTP method. */
export class MethodNotAllowedError extends HubError {
  readonly code = 'method_not_allowed';

  constructor(readonly allowed: readonly string[]) {
    super(`method not allowed; allowed: ${allowed.join(', ')}`);
  }
}

/** The record is not in a state that allows the requested action. */
export class InvalidTransitionError extends HubError {
  readonly code = 'invalid_transition';

  constructor(
    readonly action: string,
    readonly fromState: string,
  ) {
    super(`cannot ${action} a record that is ${fromState}`);
  }
}

/** Another request changed the record between our read and our write. */
export class ConcurrentModificationError extends HubError {
  readonly code = 'conflict';

  constructor(readonly id: string) {
    super(`record ${id} was changed by another request`);
  }
}

/** The request body is larger than the hub accepts. */
export class PayloadTooLargeError extends HubError {
  readonly code = 'payload_too_large';

  constructor(readonly limitBytes: number) {
    super(`request body exceeds ${limitBytes} bytes`);
  }
}

/** A workflow step failed and its error policy says the request must fail. */
export class StepFailedError extends HubError {
  readonly code = 'step_failed';

  constructor(
    readonly stepName: string,
    cause: unknown,
  ) {
    super(`workflow step ${stepName} failed`, { cause });
  }
}

/**
 * A descriptor, schema or registry is misconfigured. Raised while the hub is
 * being assembled, never while serving a request a caller could influence.
 */
export class ConfigurationError extends Error {
  constructor(
    message: string,
    readonly problems: readonly string[] = [],
  ) {
    super(problems.length > 0 ? `${message}:\n  - ${problems.join('\n  - ')}` : message);
    this.name = 'ConfigurationError';
  }
}

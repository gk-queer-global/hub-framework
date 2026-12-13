/** Raised when a value object is built from a value that breaks its rules. */
export class InvalidValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidValueError';
  }
}

const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Shared behaviour of the small string identifiers below. */
abstract class Slug {
  readonly value: string;

  protected constructor(kind: string, value: string) {
    if (!SLUG.test(value)) throw new InvalidValueError(`${kind} "${value}" must be lower-case words joined by hyphens`);
    this.value = value;
  }

  equals(other: Slug): boolean {
    return other.constructor === this.constructor && other.value === this.value;
  }

  toString(): string {
    return this.value;
  }

  toJSON(): string {
    return this.value;
  }
}

/** Names one prototype under evaluation (`a`, `b`). */
export class StackId extends Slug {
  private constructor(value: string) {
    super('stack id', value);
  }

  static of(value: string): StackId {
    return new StackId(value.trim().toLowerCase());
  }
}

/** Names one task of the task set (`add-field`, `fix-bug`). */
export class TaskId extends Slug {
  private constructor(value: string) {
    super('task id', value);
  }

  static of(value: string): TaskId {
    return new TaskId(value.trim());
  }
}

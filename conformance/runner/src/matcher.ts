import type { Mismatch } from './model.ts';

/** One `$name` matcher: checks an actual value against its argument. */
export interface MatcherRule {
  readonly name: string;
  check(argument: unknown, actual: unknown, path: string, subset: SubsetMatcher): Mismatch[];
}

const describeType = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

class TypeRule implements MatcherRule {
  readonly name = '$type';
  check(argument: unknown, actual: unknown, path: string): Mismatch[] {
    return describeType(actual) === argument
      ? []
      : [{ path, message: `expected type ${String(argument)}, got ${describeType(actual)}` }];
  }
}

class RegexRule implements MatcherRule {
  readonly name = '$regex';
  check(argument: unknown, actual: unknown, path: string): Mismatch[] {
    if (typeof actual !== 'string') return [{ path, message: `expected a string for $regex, got ${describeType(actual)}` }];
    return new RegExp(String(argument)).test(actual)
      ? []
      : [{ path, message: `"${actual}" does not match /${String(argument)}/` }];
  }
}

class LengthRule implements MatcherRule {
  readonly name = '$length';
  check(argument: unknown, actual: unknown, path: string): Mismatch[] {
    const length = Array.isArray(actual) || typeof actual === 'string' ? actual.length : undefined;
    return length === argument ? [] : [{ path, message: `expected length ${String(argument)}, got ${String(length)}` }];
  }
}

class MinLengthRule implements MatcherRule {
  readonly name = '$minLength';
  check(argument: unknown, actual: unknown, path: string): Mismatch[] {
    const length = Array.isArray(actual) || typeof actual === 'string' ? actual.length : -1;
    return length >= Number(argument) ? [] : [{ path, message: `expected length of at least ${String(argument)}, got ${length}` }];
  }
}

class ContainsRule implements MatcherRule {
  readonly name = '$contains';
  check(argument: unknown, actual: unknown, path: string, subset: SubsetMatcher): Mismatch[] {
    if (!Array.isArray(actual)) return [{ path, message: `expected an array for $contains, got ${describeType(actual)}` }];
    const found = actual.some((item, index) => subset.match(argument, item, `${path}.${index}`).length === 0);
    return found ? [] : [{ path, message: `no element matches ${JSON.stringify(argument)}` }];
  }
}

class NotContainsRule implements MatcherRule {
  readonly name = '$notContains';
  check(argument: unknown, actual: unknown, path: string, subset: SubsetMatcher): Mismatch[] {
    if (!Array.isArray(actual)) return [{ path, message: `expected an array for $notContains, got ${describeType(actual)}` }];
    const index = actual.findIndex((item, i) => subset.match(argument, item, `${path}.${i}`).length === 0);
    return index === -1 ? [] : [{ path: `${path}.${index}`, message: `element matches ${JSON.stringify(argument)} but should not` }];
  }
}

/** Registry of matcher rules, keyed by `$name`. */
export class MatcherRegistry {
  readonly #rules = new Map<string, MatcherRule>();

  register(rule: MatcherRule): this {
    this.#rules.set(rule.name, rule);
    return this;
  }

  get(name: string): MatcherRule | undefined {
    return this.#rules.get(name);
  }

  static withDefaults(): MatcherRegistry {
    return new MatcherRegistry()
      .register(new TypeRule())
      .register(new RegexRule())
      .register(new LengthRule())
      .register(new MinLengthRule())
      .register(new ContainsRule())
      .register(new NotContainsRule());
  }
}

/**
 * Subset match: every key in the expected value must match the actual value;
 * keys the expectation does not mention are ignored. An object whose keys all
 * start with `$` is a matcher object.
 */
export class SubsetMatcher {
  readonly #registry: MatcherRegistry;

  constructor(registry: MatcherRegistry = MatcherRegistry.withDefaults()) {
    this.#registry = registry;
  }

  match(expected: unknown, actual: unknown, path = '$'): Mismatch[] {
    if (isPlainObject(expected) && this.#isMatcherObject(expected)) {
      return Object.entries(expected).flatMap(([name, argument]) => {
        const rule = this.#registry.get(name);
        if (!rule) return [{ path, message: `unknown matcher ${name}` }];
        return rule.check(argument, actual, path, this);
      });
    }
    if (isPlainObject(expected)) {
      if (!isPlainObject(actual)) return [{ path, message: `expected an object, got ${describeType(actual)}` }];
      return Object.entries(expected).flatMap(([key, value]) => this.match(value, actual[key], `${path}.${key}`));
    }
    if (Array.isArray(expected)) {
      if (!Array.isArray(actual)) return [{ path, message: `expected an array, got ${describeType(actual)}` }];
      if (expected.length !== actual.length) return [{ path, message: `expected ${expected.length} elements, got ${actual.length}` }];
      return expected.flatMap((value, index) => this.match(value, actual[index], `${path}.${index}`));
    }
    return Object.is(expected, actual)
      ? []
      : [{ path, message: `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}` }];
  }

  #isMatcherObject(value: Record<string, unknown>): boolean {
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every((key) => key.startsWith('$'));
  }
}

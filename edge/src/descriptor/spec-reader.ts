/**
 * A tiny path-aware reader for untrusted plain objects (parsed YAML or JSON).
 * It collects every problem with its location instead of stopping at the
 * first one, so a broken descriptor is reported in one go.
 */
export class SpecReader {
  constructor(
    private readonly value: unknown,
    readonly path: string,
    private readonly problems: string[],
  ) {}

  /** A reader for the document root. */
  static root(value: unknown, problems: string[]): SpecReader {
    return new SpecReader(value, '', problems);
  }

  get raw(): unknown {
    return this.value;
  }

  get isPresent(): boolean {
    return this.value !== undefined && this.value !== null;
  }

  /** Records a problem at this reader's path. */
  report(message: string): void {
    this.problems.push(`${this.path || '(root)'}: ${message}`);
  }

  /** A reader for one property; reports when this value is not an object. */
  field(name: string): SpecReader {
    const childPath = this.path ? `${this.path}.${name}` : name;
    if (!this.isPresent) return new SpecReader(undefined, childPath, this.problems);
    if (typeof this.value !== 'object' || Array.isArray(this.value)) {
      this.report('must be an object');
      return new SpecReader(undefined, childPath, this.problems);
    }
    return new SpecReader((this.value as Record<string, unknown>)[name], childPath, this.problems);
  }

  /** Readers for each element; reports when present but not an array. */
  items(): SpecReader[] {
    if (!this.isPresent) return [];
    if (!Array.isArray(this.value)) {
      this.report('must be a list');
      return [];
    }
    return this.value.map((item, index) => new SpecReader(item, `${this.path}[${index}]`, this.problems));
  }

  string(): string | undefined {
    if (!this.isPresent) return undefined;
    if (typeof this.value !== 'string' || this.value.trim() === '') {
      this.report('must be a non-empty string');
      return undefined;
    }
    return this.value;
  }

  requiredString(): string {
    const value = this.string();
    if (value === undefined && !this.isPresent) this.report('is required');
    return value ?? '';
  }

  boolean(fallback: boolean): boolean {
    if (!this.isPresent) return fallback;
    if (typeof this.value === 'boolean') return this.value;
    if (typeof this.value === 'string' && /^(true|false)$/iu.test(this.value)) return this.value.toLowerCase() === 'true';
    this.report('must be true or false');
    return fallback;
  }

  integer(fallback: number): number {
    if (!this.isPresent) return fallback;
    if (typeof this.value === 'number' && Number.isInteger(this.value)) return this.value;
    this.report('must be a whole number');
    return fallback;
  }

  stringList(): string[] {
    return this.items()
      .map((item) => item.string())
      .filter((item): item is string => item !== undefined);
  }

  /** The value as a plain object (empty when absent). */
  record(): Readonly<Record<string, unknown>> {
    if (!this.isPresent) return {};
    if (typeof this.value !== 'object' || Array.isArray(this.value)) {
      this.report('must be an object');
      return {};
    }
    return this.value as Record<string, unknown>;
  }

  /**
   * Maps a string onto one of `choices`, ignoring case and treating listed
   * aliases as their canonical value.
   */
  choice<T extends string>(choices: Readonly<Record<string, T>>, fallback: T): T {
    if (!this.isPresent) return fallback;
    if (typeof this.value !== 'string') {
      this.report(`must be one of ${[...new Set(Object.values(choices))].join(', ')}`);
      return fallback;
    }
    const match = choices[this.value.toLowerCase()];
    if (match === undefined) {
      this.report(`"${this.value}" is not one of ${[...new Set(Object.values(choices))].join(', ')}`);
      return fallback;
    }
    return match;
  }
}

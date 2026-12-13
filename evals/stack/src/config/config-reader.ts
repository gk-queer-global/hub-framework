/** Raised for a missing or malformed field; the message names the field path. */
export class ConfigError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.path = path;
    this.name = 'ConfigError';
  }
}

type Resolver = (text: string) => string;

/** Typed, path-aware access to one object of parsed YAML. */
export class ConfigReader {
  readonly #data: Record<string, unknown>;
  readonly #path: string;
  readonly #resolve: Resolver;

  constructor(data: unknown, path: string, resolve: Resolver) {
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new ConfigError(path, 'must be a mapping');
    this.#data = data as Record<string, unknown>;
    this.#path = path;
    this.#resolve = resolve;
  }

  get path(): string {
    return this.#path;
  }

  has(key: string): boolean {
    return this.#data[key] !== undefined && this.#data[key] !== null;
  }

  string(key: string): string {
    const value = this.#data[key];
    if (typeof value !== 'string' && typeof value !== 'number') throw new ConfigError(this.#at(key), 'is required and must be a string');
    return this.#resolveAt(key, String(value));
  }

  optionalString(key: string, fallback: string): string {
    return this.has(key) ? this.string(key) : fallback;
  }

  number(key: string, fallback: number): number {
    if (!this.has(key)) return fallback;
    const value = this.#data[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new ConfigError(this.#at(key), 'must be a number');
    return value;
  }

  oneOf<T extends string>(key: string, allowed: readonly T[], fallback?: T): T {
    if (!this.has(key) && fallback !== undefined) return fallback;
    const value = this.string(key);
    if (!(allowed as readonly string[]).includes(value)) throw new ConfigError(this.#at(key), `must be one of ${allowed.join(', ')}; got ${value}`);
    return value as T;
  }

  strings(key: string): string[] {
    if (!this.has(key)) return [];
    const value = this.#data[key];
    const list = typeof value === 'string' ? [value] : value;
    if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) throw new ConfigError(this.#at(key), 'must be a string or a list of strings');
    return (list as string[]).map((item, index) => this.#resolveAt(`${key}[${index}]`, item));
  }

  stringMap(key: string): Record<string, string> {
    if (!this.has(key)) return {};
    const reader = this.object(key);
    return Object.fromEntries(reader.keys().map((name) => [name, reader.string(name)]));
  }

  object(key: string): ConfigReader {
    if (!this.has(key)) throw new ConfigError(this.#at(key), 'is required');
    return new ConfigReader(this.#data[key], this.#at(key), this.#resolve);
  }

  optionalObject(key: string): ConfigReader | undefined {
    return this.has(key) ? this.object(key) : undefined;
  }

  list(key: string): ConfigReader[] {
    if (!this.has(key)) return [];
    const value = this.#data[key];
    if (!Array.isArray(value)) throw new ConfigError(this.#at(key), 'must be a list');
    return value.map((item, index) => new ConfigReader(item, `${this.#at(key)}[${index}]`, this.#resolve));
  }

  keys(): string[] {
    return Object.keys(this.#data);
  }

  #at(key: string): string {
    return `${this.#path}.${key}`;
  }

  #resolveAt(key: string, text: string): string {
    try {
      return this.#resolve(text);
    } catch (error) {
      throw new ConfigError(this.#at(key), (error as Error).message);
    }
  }
}

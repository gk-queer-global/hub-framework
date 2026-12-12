/** Replaces `${NAME}` placeholders using saved values first, then the environment. */
export class TemplateResolver {
  readonly #saved = new Map<string, string>();
  readonly #environment: Readonly<Record<string, string | undefined>>;

  constructor(environment: Readonly<Record<string, string | undefined>>) {
    this.#environment = environment;
  }

  save(name: string, value: unknown): void {
    if (value === undefined || value === null) {
      throw new Error(`cannot save "${name}": the response has no value at that path`);
    }
    this.#saved.set(name, typeof value === 'string' ? value : JSON.stringify(value));
  }

  resolveString(text: string): string {
    return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => {
      const value = this.#saved.get(name) ?? this.#environment[name];
      if (value === undefined) throw new Error(`no value for placeholder \${${name}}`);
      return value;
    });
  }

  /** Resolves placeholders in every string inside a JSON-like value. */
  resolve<T>(value: T): T {
    if (typeof value === 'string') return this.resolveString(value) as T;
    if (Array.isArray(value)) return value.map((item) => this.resolve(item)) as T;
    if (value !== null && typeof value === 'object') {
      const entries = Object.entries(value).map(([key, item]) => [key, this.resolve(item)]);
      return Object.fromEntries(entries) as T;
    }
    return value;
  }
}

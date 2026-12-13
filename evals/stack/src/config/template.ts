/** `${NAME}` placeholders resolved from a variable table. */
export class TemplateString {
  static readonly #pattern = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

  /**
   * Replaces every `${NAME}` found in `variables`. Names listed in `deferred`
   * are left as they are (resolved later, for example a per-run directory);
   * any other unknown name is an error.
   */
  static resolve(text: string, variables: Readonly<Record<string, string | undefined>>, deferred: ReadonlySet<string> = new Set()): string {
    return text.replace(TemplateString.#pattern, (whole, name: string) => {
      const value = variables[name];
      if (value !== undefined) return value;
      if (deferred.has(name)) return whole;
      throw new Error(`unknown variable \${${name}}`);
    });
  }
}

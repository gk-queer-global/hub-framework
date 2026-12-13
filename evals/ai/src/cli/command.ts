import type { Harness } from '../harness.ts';

/** Where a command writes: results to `out`, progress and errors to `err`. */
export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

/** Raised for a wrong command line; the CLI prints the usage and exits with 2. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface CommandContext {
  readonly io: CliIo;
  /** Loads the harness lazily, so `help` works without stacks.yaml being valid. */
  harness(): Promise<Harness>;
}

/** One CLI sub-command. Returns the process exit code. */
export interface Command {
  readonly name: string;
  readonly usage: string;
  readonly summary: string;
  run(args: readonly string[], context: CommandContext): Promise<number>;
}

/** Reads an integer option such as `--port`. */
export function integerOption(values: Record<string, unknown>, name: string, options: { min?: number; max?: number; required?: boolean } = {}): number | undefined {
  const raw = values[name];
  if (raw === undefined) {
    if (options.required) throw new UsageError(`--${name} is required`);
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < (options.min ?? 0) || value > (options.max ?? Number.MAX_SAFE_INTEGER)) {
    throw new UsageError(`--${name} must be a whole number${options.min !== undefined ? ` from ${options.min}` : ''}${options.max !== undefined ? ` to ${options.max}` : ''}, got "${String(raw)}"`);
  }
  return value;
}

/** Requires exactly `count` positional arguments. */
export function positionals(values: readonly string[], names: readonly string[]): string[] {
  if (values.length !== names.length) throw new UsageError(`expected ${names.length} arguments (${names.join(', ')}), got ${values.length}`);
  return [...values];
}

/** Structured fields attached to a log entry. */
export type LogFields = Readonly<Record<string, unknown>>;

/** Log levels, lowest first. */
export const LOG_LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR'] as const;

/** One log level. */
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Writes structured log entries. */
export interface Logger {
  log(level: LogLevel, message: string, fields?: LogFields): void;
}

/** Parses a level name case-insensitively, falling back to `INFO`. */
export function parseLogLevel(value: unknown): LogLevel {
  const upper = typeof value === 'string' ? value.toUpperCase() : '';
  return (LOG_LEVELS as readonly string[]).includes(upper) ? (upper as LogLevel) : 'INFO';
}

/**
 * Writes one JSON object per line through `console`, which Workers Logs and
 * `wrangler tail` pick up as structured logs.
 */
export class ConsoleJsonLogger implements Logger {
  constructor(private readonly minimum: LogLevel = 'INFO') {}

  log(level: LogLevel, message: string, fields: LogFields = {}): void {
    if (LOG_LEVELS.indexOf(level) < LOG_LEVELS.indexOf(this.minimum)) return;
    const line = JSON.stringify({ level, message, ...fields });
    if (level === 'ERROR') console.error(line);
    else if (level === 'WARN') console.warn(line);
    else console.log(line);
  }
}

/** Discards everything. */
export class NullLogger implements Logger {
  log(): void {}
}

/** Keeps entries in memory, for tests. */
export class MemoryLogger implements Logger {
  readonly entries: { level: LogLevel; message: string; fields: LogFields }[] = [];

  log(level: LogLevel, message: string, fields: LogFields = {}): void {
    this.entries.push({ level, message, fields });
  }
}

import { InvalidValueError } from './identifiers.ts';

/**
 * What the person running the solver measured on their side. The harness
 * never measures these; they are carried into the result and the report.
 */
export class SolverMetrics {
  readonly agent: string | undefined;
  readonly tokens: number | undefined;
  readonly toolCalls: number | undefined;
  readonly wallTimeSeconds: number | undefined;

  constructor(init: { agent?: string; tokens?: number; toolCalls?: number; wallTimeSeconds?: number } = {}) {
    for (const [name, value] of [['tokens', init.tokens], ['toolCalls', init.toolCalls], ['wallTimeSeconds', init.wallTimeSeconds]] as const) {
      if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new InvalidValueError(`${name} must be a number of at least 0, got ${value}`);
    }
    this.agent = init.agent;
    this.tokens = init.tokens;
    this.toolCalls = init.toolCalls;
    this.wallTimeSeconds = init.wallTimeSeconds;
  }

  static readonly EMPTY = new SolverMetrics();

  get isEmpty(): boolean {
    return this.agent === undefined && this.tokens === undefined && this.toolCalls === undefined && this.wallTimeSeconds === undefined;
  }

  static fromJSON(json: unknown): SolverMetrics {
    if (json === null || typeof json !== 'object') return SolverMetrics.EMPTY;
    const raw = json as Record<string, unknown>;
    const numberOrUndefined = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
    return new SolverMetrics({
      ...(typeof raw['agent'] === 'string' ? { agent: raw['agent'] } : {}),
      ...optional('tokens', numberOrUndefined(raw['tokens'])),
      ...optional('toolCalls', numberOrUndefined(raw['toolCalls'])),
      ...optional('wallTimeSeconds', numberOrUndefined(raw['wallTimeSeconds'])),
    });
  }

  toJSON(): Record<string, unknown> {
    return {
      ...optional('agent', this.agent),
      ...optional('tokens', this.tokens),
      ...optional('toolCalls', this.toolCalls),
      ...optional('wallTimeSeconds', this.wallTimeSeconds),
    };
  }
}

const optional = <T>(name: string, value: T | undefined): Record<string, T> => (value === undefined ? {} : { [name]: value });

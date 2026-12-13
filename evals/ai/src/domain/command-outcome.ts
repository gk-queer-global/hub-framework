/** How one external command ended: what ran, its exit code, how long it took and the end of its output. */
export class CommandOutcome {
  /** Characters of output kept, from the end (failures are usually reported last). */
  static readonly OUTPUT_TAIL = 4000;

  readonly label: string;
  readonly command: string;
  readonly exitCode: number | null;
  readonly durationMs: number;
  readonly timedOut: boolean;
  readonly outputTail: string;

  constructor(init: { label: string; command: string; exitCode: number | null; durationMs: number; timedOut?: boolean; output?: string }) {
    this.label = init.label;
    this.command = init.command;
    this.exitCode = init.exitCode;
    this.durationMs = Math.round(init.durationMs);
    this.timedOut = init.timedOut ?? false;
    const output = init.output ?? '';
    this.outputTail = output.length > CommandOutcome.OUTPUT_TAIL ? output.slice(-CommandOutcome.OUTPUT_TAIL) : output;
  }

  get succeeded(): boolean {
    return this.exitCode === 0 && !this.timedOut;
  }

  static skipped(label: string, reason: string): CommandOutcome {
    return new CommandOutcome({ label, command: `(skipped: ${reason})`, exitCode: null, durationMs: 0, output: reason });
  }

  static fromJSON(json: unknown): CommandOutcome {
    const raw = json as Record<string, unknown>;
    return new CommandOutcome({
      label: String(raw['label']),
      command: String(raw['command']),
      exitCode: typeof raw['exitCode'] === 'number' ? raw['exitCode'] : null,
      durationMs: Number(raw['durationMs'] ?? 0),
      timedOut: raw['timedOut'] === true,
      output: typeof raw['outputTail'] === 'string' ? raw['outputTail'] : '',
    });
  }

  toJSON(): Record<string, unknown> {
    return {
      label: this.label,
      command: this.command,
      exitCode: this.exitCode,
      succeeded: this.succeeded,
      durationMs: this.durationMs,
      timedOut: this.timedOut,
      outputTail: this.outputTail,
    };
  }
}

/** Several commands that must all succeed, such as a stack's own test suites. */
export class CommandSequenceOutcome {
  readonly outcomes: readonly CommandOutcome[];

  constructor(outcomes: readonly CommandOutcome[]) {
    this.outcomes = Object.freeze([...outcomes]);
  }

  get succeeded(): boolean {
    return this.outcomes.length > 0 && this.outcomes.every((outcome) => outcome.succeeded);
  }

  get durationMs(): number {
    return this.outcomes.reduce((sum, outcome) => sum + outcome.durationMs, 0);
  }

  get failedLabels(): string[] {
    return this.outcomes.filter((outcome) => !outcome.succeeded).map((outcome) => outcome.label);
  }

  static fromJSON(json: unknown): CommandSequenceOutcome {
    const raw = json as { outcomes?: unknown[] };
    return new CommandSequenceOutcome((raw.outcomes ?? []).map((item) => CommandOutcome.fromJSON(item)));
  }

  toJSON(): Record<string, unknown> {
    return { succeeded: this.succeeded, durationMs: this.durationMs, outcomes: this.outcomes.map((outcome) => outcome.toJSON()) };
  }
}

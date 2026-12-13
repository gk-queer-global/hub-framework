/** Size of the solver's change against the prepared baseline commit (`git diff --shortstat`). */
export class ChangeSummary {
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly files: readonly string[];

  constructor(init: { filesChanged: number; insertions: number; deletions: number; files?: readonly string[] }) {
    this.filesChanged = init.filesChanged;
    this.insertions = init.insertions;
    this.deletions = init.deletions;
    this.files = Object.freeze([...(init.files ?? [])]);
  }

  static readonly NONE = new ChangeSummary({ filesChanged: 0, insertions: 0, deletions: 0 });

  /** Parses `git diff --shortstat` output such as ` 3 files changed, 10 insertions(+), 2 deletions(-)`. */
  static parseShortStat(text: string, files: readonly string[] = []): ChangeSummary {
    const number = (pattern: RegExp): number => Number(pattern.exec(text)?.[1] ?? 0);
    return new ChangeSummary({
      filesChanged: number(/(\d+) files? changed/),
      insertions: number(/(\d+) insertions?\(\+\)/),
      deletions: number(/(\d+) deletions?\(-\)/),
      files,
    });
  }

  get isEmpty(): boolean {
    return this.filesChanged === 0;
  }

  static fromJSON(json: unknown): ChangeSummary {
    const raw = (json ?? {}) as Record<string, unknown>;
    return new ChangeSummary({
      filesChanged: Number(raw['filesChanged'] ?? 0),
      insertions: Number(raw['insertions'] ?? 0),
      deletions: Number(raw['deletions'] ?? 0),
      files: Array.isArray(raw['files']) ? (raw['files'] as string[]) : [],
    });
  }

  toJSON(): Record<string, unknown> {
    return { filesChanged: this.filesChanged, insertions: this.insertions, deletions: this.deletions, files: this.files };
  }
}

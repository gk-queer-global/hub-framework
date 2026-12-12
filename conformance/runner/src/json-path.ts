/** Reads a value from parsed JSON by a dot path such as `items.0.id`. */
export class DotPath {
  readonly segments: readonly string[];

  constructor(path: string) {
    if (path.trim() === '') throw new Error('dot path must not be empty');
    this.segments = path.split('.');
  }

  read(value: unknown): unknown {
    let current: unknown = value;
    for (const segment of this.segments) {
      if (Array.isArray(current) && /^\d+$/.test(segment)) {
        current = current[Number(segment)];
      } else if (current !== null && typeof current === 'object') {
        current = (current as Record<string, unknown>)[segment];
      } else {
        return undefined;
      }
    }
    return current;
  }
}

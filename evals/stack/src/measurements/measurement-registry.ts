import type { Measurement, Phase } from './measurement.ts';

/** Measurements by id, in registration order (the order they run within a phase). */
export class MeasurementRegistry {
  readonly #byId = new Map<string, Measurement>();

  register(measurement: Measurement): this {
    if (this.#byId.has(measurement.id)) throw new Error(`measurement ${measurement.id} is already registered`);
    this.#byId.set(measurement.id, measurement);
    return this;
  }

  get(id: string): Measurement {
    const measurement = this.#byId.get(id);
    if (!measurement) throw new Error(`unknown measurement ${id}; known: ${this.ids().join(', ')}`);
    return measurement;
  }

  ids(): string[] {
    return [...this.#byId.keys()];
  }

  all(): Measurement[] {
    return [...this.#byId.values()];
  }

  inPhase(phase: Phase): Measurement[] {
    return this.all().filter((measurement) => measurement.phase === phase);
  }

  /** A registry holding only the given ids (registration order kept). */
  select(ids: readonly string[]): MeasurementRegistry {
    ids.forEach((id) => this.get(id));
    const selected = new MeasurementRegistry();
    for (const measurement of this.all()) if (ids.includes(measurement.id)) selected.register(measurement);
    return selected;
  }
}

import { ConfigurationError } from '../core/errors.js';
import type { StepSpec } from '../descriptor/aggregate-descriptor.js';
import type { StepDependencies, StepFactory, WorkflowStep } from './workflow-step.js';

/**
 * Maps a step `type` from a descriptor to the factory that builds it. Apps
 * add their own types with {@link register}; the hub never switches on type
 * names itself.
 */
export class StepRegistry {
  readonly #factories = new Map<string, StepFactory>();

  /** Adds a step type. Type names are matched case-insensitively. */
  register(type: string, factory: StepFactory): this {
    const key = type.toLowerCase();
    if (this.#factories.has(key)) throw new ConfigurationError(`step type ${type} is registered twice`);
    this.#factories.set(key, factory);
    return this;
  }

  has(type: string): boolean {
    return this.#factories.has(type.toLowerCase());
  }

  /** Builds the step a descriptor entry describes. */
  create(spec: StepSpec, dependencies: StepDependencies): WorkflowStep {
    const factory = this.#factories.get(spec.type.toLowerCase());
    if (!factory) throw new ConfigurationError(`step "${spec.name}" has unknown type "${spec.type}"`, [`known types: ${this.types().join(', ')}`]);
    return factory(spec, dependencies);
  }

  /** Registered type names. */
  types(): string[] {
    return [...this.#factories.keys()];
  }
}

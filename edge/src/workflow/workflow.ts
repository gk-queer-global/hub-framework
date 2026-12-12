import { StepFailedError } from '../core/errors.js';
import type { StepSpec } from '../descriptor/aggregate-descriptor.js';
import type { Exchange } from './exchange.js';
import type { StepRegistry } from './step-registry.js';
import type { StepDependencies, WorkflowStep } from './workflow-step.js';

interface ScheduledStep {
  readonly spec: StepSpec;
  readonly step: WorkflowStep;
}

/**
 * An ordered chain of steps. Lower precedence runs first; steps with equal
 * precedence keep their descriptor order (as in the Go hub's `WorkflowTasks`).
 * Disabled steps are skipped. `async` steps run in the background; `sync`
 * steps are awaited, and a failure follows the step's `onError` policy.
 */
export class Workflow {
  private constructor(
    private readonly steps: readonly ScheduledStep[],
    private readonly dependencies: StepDependencies,
  ) {}

  /** Builds the chain from descriptor entries through a registry. */
  static fromSpecs(specs: readonly StepSpec[], registry: StepRegistry, dependencies: StepDependencies): Workflow {
    const steps = specs
      .map((spec, index) => ({ spec, index }))
      .filter(({ spec }) => spec.enabled)
      .sort((a, b) => a.spec.precedence - b.spec.precedence || a.index - b.index)
      .map(({ spec }) => ({ spec, step: registry.create(spec, dependencies) }));
    return new Workflow(steps, dependencies);
  }

  /** A workflow with no steps. */
  static empty(dependencies: StepDependencies): Workflow {
    return new Workflow([], dependencies);
  }

  get size(): number {
    return this.steps.length;
  }

  /** Step names in the order they run. */
  get order(): readonly string[] {
    return this.steps.map(({ spec }) => spec.name);
  }

  /**
   * Runs every step against the exchange.
   * @throws StepFailedError when a `sync` step with policy `fail` throws.
   */
  async apply(exchange: Exchange): Promise<void> {
    for (const { spec, step } of this.steps) {
      if (spec.execution === 'async') {
        this.dependencies.scheduler.schedule(this.#run(spec, step, exchange).catch(() => undefined));
      } else {
        await this.#run(spec, step, exchange);
      }
    }
  }

  async #run(spec: StepSpec, step: WorkflowStep, exchange: Exchange): Promise<void> {
    try {
      await step.apply(exchange);
    } catch (error) {
      if (spec.onError !== 'ignore') {
        this.dependencies.logger.log('ERROR', 'workflow step failed', {
          step: spec.name,
          type: spec.type,
          requestId: exchange.requestId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      if (spec.onError === 'fail') throw new StepFailedError(spec.name, error);
    }
  }
}

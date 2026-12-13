import type { StepSpec } from '../../descriptor/aggregate-descriptor.js';
import type { WorkflowStep } from '../workflow-step.js';

/** Does nothing; useful as a placeholder while wiring descriptors. */
export class NoopStep implements WorkflowStep {
  constructor(readonly name: string) {}

  async apply(): Promise<void> {}
}

/** Factory for the `Noop` step type. */
export const noopFactory = (spec: StepSpec): NoopStep => new NoopStep(spec.name);

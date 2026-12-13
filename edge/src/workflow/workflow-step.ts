import type { BackgroundScheduler } from '../core/ports.js';
import type { StepSpec } from '../descriptor/aggregate-descriptor.js';
import type { Logger } from '../logging/logger.js';
import type { Exchange } from './exchange.js';

/**
 * Port: one unit of work applied to an exchange before (inbound) or after
 * (outbound) the target runs. The edge counterpart of the Go hub's `Task`.
 */
export interface WorkflowStep {
  readonly name: string;
  apply(exchange: Exchange): Promise<void>;
}

/** What a step factory may use. */
export interface StepDependencies {
  readonly logger: Logger;
  readonly scheduler: BackgroundScheduler;
}

/** Builds a step from its descriptor entry. */
export type StepFactory = (spec: StepSpec, dependencies: StepDependencies) => WorkflowStep;

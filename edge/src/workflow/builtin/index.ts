import { StepRegistry } from '../step-registry.js';
import { requestLoggerFactory, responseLoggerFactory } from './log-writer-step.js';
import { noopFactory } from './noop-step.js';

export { LogWriterStep, requestLoggerFactory, responseLoggerFactory } from './log-writer-step.js';
export { NoopStep, noopFactory } from './noop-step.js';

/**
 * A registry holding the built-in step types the Go hub's example
 * descriptors use: `LogWriter`, `RequestLogger`, `ResponseLogger` and `Noop`.
 */
export function createBuiltinStepRegistry(): StepRegistry {
  return new StepRegistry()
    .register('LogWriter', requestLoggerFactory)
    .register('RequestLogger', requestLoggerFactory)
    .register('ResponseLogger', responseLoggerFactory)
    .register('Noop', noopFactory);
}

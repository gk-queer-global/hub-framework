import type { StepSpec } from '../../descriptor/aggregate-descriptor.js';
import { parseLogLevel, type Logger, type LogLevel } from '../../logging/logger.js';
import type { Exchange } from '../exchange.js';
import { renderTemplate } from '../template.js';
import type { StepDependencies, WorkflowStep } from '../workflow-step.js';

interface LogField {
  readonly name: string;
  readonly value: string;
}

/**
 * Logs one structured entry per request. Config (same keys as the Go hub):
 * `logAtLevel` and `fields: [{ name, value }]`, where `value` may use
 * template paths such as `{{.Response.StatusCode}}`. Without fields it logs
 * the default fields of its flavour (request or response).
 */
export class LogWriterStep implements WorkflowStep {
  readonly name: string;
  readonly #level: LogLevel;
  readonly #fields: readonly LogField[];

  constructor(
    spec: StepSpec,
    private readonly logger: Logger,
    defaultFields: readonly LogField[],
  ) {
    this.name = spec.name;
    this.#level = parseLogLevel(spec.config['logAtLevel']);
    const configured = Array.isArray(spec.config['fields']) ? (spec.config['fields'] as unknown[]) : [];
    const fields = configured.flatMap((field) => {
      if (typeof field !== 'object' || field === null) return [];
      const { name, value } = field as Record<string, unknown>;
      return typeof name === 'string' && typeof value === 'string' ? [{ name, value }] : [];
    });
    this.#fields = fields.length > 0 ? fields : defaultFields;
  }

  async apply(exchange: Exchange): Promise<void> {
    const view = exchange.templateView();
    const fields = Object.fromEntries(this.#fields.map((field) => [field.name, renderTemplate(field.value, view)]));
    this.logger.log(this.#level, this.name, { requestId: exchange.requestId, ...fields });
  }
}

const REQUEST_FIELDS: readonly LogField[] = [
  { name: 'method', value: '{{.Request.Method}}' },
  { name: 'path', value: '{{.Request.URL.Path}}' },
];

const RESPONSE_FIELDS: readonly LogField[] = [...REQUEST_FIELDS, { name: 'responseCode', value: '{{.Response.StatusCode}}' }];

/** Factory for the `LogWriter` and `RequestLogger` step types. */
export const requestLoggerFactory = (spec: StepSpec, dependencies: StepDependencies): WorkflowStep =>
  new LogWriterStep(spec, dependencies.logger, REQUEST_FIELDS);

/** Factory for the `ResponseLogger` step type. */
export const responseLoggerFactory = (spec: StepSpec, dependencies: StepDependencies): WorkflowStep =>
  new LogWriterStep(spec, dependencies.logger, RESPONSE_FIELDS);

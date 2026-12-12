import { describe, expect, it } from 'vitest';
import {
  ConfigurationError,
  Exchange,
  MemoryLogger,
  Principal,
  StepFailedError,
  StepRegistry,
  Workflow,
  createBuiltinStepRegistry,
  renderTemplate,
  type StepSpec,
} from '../../src/index.js';
import { CollectingScheduler } from '../support/fixtures.js';

const spec = (overrides: Partial<StepSpec> & Pick<StepSpec, 'name' | 'type'>): StepSpec => ({
  precedence: 0,
  execution: 'sync',
  onError: 'fail',
  mustFinish: true,
  enabled: true,
  config: {},
  ...overrides,
});

const exchange = (): Exchange =>
  new Exchange('req-1', 'POST', new URL('https://hub.test/api/resource?x=1'), new Headers(), Principal.anonymous(), { apiName: 'api', serviceName: 'resource' });

function recordingRegistry(log: string[]): StepRegistry {
  return new StepRegistry()
    .register('Record', (stepSpec) => ({ name: stepSpec.name, apply: async () => void log.push(stepSpec.name) }))
    .register('Explode', (stepSpec) => ({
      name: stepSpec.name,
      apply: async () => {
        log.push(stepSpec.name);
        throw new Error('boom');
      },
    }));
}

describe('Workflow', () => {
  it('runs enabled steps by precedence, keeping descriptor order on ties', async () => {
    const log: string[] = [];
    const dependencies = { logger: new MemoryLogger(), scheduler: new CollectingScheduler() };
    const workflow = Workflow.fromSpecs(
      [
        spec({ name: 'c', type: 'Record', precedence: 5 }),
        spec({ name: 'a', type: 'Record', precedence: 1 }),
        spec({ name: 'skipped', type: 'Record', precedence: 0, enabled: false }),
        spec({ name: 'b', type: 'Record', precedence: 1 }),
      ],
      recordingRegistry(log),
      dependencies,
    );
    expect(workflow.order).toEqual(['a', 'b', 'c']);
    await workflow.apply(exchange());
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('follows onError: fail stops with StepFailedError, log and ignore continue', async () => {
    const log: string[] = [];
    const logger = new MemoryLogger();
    const dependencies = { logger, scheduler: new CollectingScheduler() };
    const registry = recordingRegistry(log);
    const tolerant = Workflow.fromSpecs(
      [spec({ name: 'quiet', type: 'Explode', onError: 'ignore' }), spec({ name: 'loud', type: 'Explode', onError: 'log' }), spec({ name: 'after', type: 'Record' })],
      registry,
      dependencies,
    );
    await tolerant.apply(exchange());
    expect(log).toEqual(['quiet', 'loud', 'after']);
    expect(logger.entries.map((entry) => entry.fields['step'])).toEqual(['loud']);

    const strict = Workflow.fromSpecs([spec({ name: 'fatal', type: 'Explode' }), spec({ name: 'never', type: 'Record' })], registry, dependencies);
    await expect(strict.apply(exchange())).rejects.toBeInstanceOf(StepFailedError);
    expect(log.at(-1)).toBe('fatal');
  });

  it('hands async steps to the scheduler instead of awaiting them', async () => {
    const log: string[] = [];
    const scheduler = new CollectingScheduler();
    const workflow = Workflow.fromSpecs([spec({ name: 'background', type: 'Explode', execution: 'async' })], recordingRegistry(log), { logger: new MemoryLogger(), scheduler });
    await workflow.apply(exchange());
    expect(scheduler.pending).toHaveLength(1);
    await scheduler.flush();
    expect(log).toEqual(['background']);
  });

  it('refuses unknown step types and duplicate registrations', () => {
    const registry = createBuiltinStepRegistry();
    expect(registry.types()).toEqual(['logwriter', 'requestlogger', 'responselogger', 'noop']);
    expect(() => Workflow.fromSpecs([spec({ name: 'x', type: 'HttpService' })], registry, { logger: new MemoryLogger(), scheduler: new CollectingScheduler() })).toThrow(
      ConfigurationError,
    );
    expect(() => registry.register('noop', () => ({ name: 'n', apply: async () => undefined }))).toThrow(/twice/u);
  });

  it('logs configured fields through LogWriter templates', async () => {
    const logger = new MemoryLogger();
    const workflow = Workflow.fromSpecs(
      [
        spec({
          name: 'ResponseCodeLogger',
          type: 'LogWriter',
          config: {
            logAtLevel: 'warn',
            fields: [
              { name: 'responseCode', value: '{{.Response.StatusCode}}' },
              { name: 'path', value: '{{.Request.URL.Path}}' },
              { name: 'method', value: '{{.Method}}' },
            ],
          },
        }),
      ],
      createBuiltinStepRegistry(),
      { logger, scheduler: new CollectingScheduler() },
    );
    const current = exchange();
    current.response = { status: 201, body: {} };
    await workflow.apply(current);
    expect(logger.entries).toEqual([
      { level: 'WARN', message: 'ResponseCodeLogger', fields: { requestId: 'req-1', responseCode: '201', path: '/api/resource', method: 'POST' } },
    ]);
  });
});

describe('renderTemplate', () => {
  it('replaces dotted paths and leaves other text alone', () => {
    const view = { Request: { Method: 'GET', URL: { Path: '/x' } }, Response: { Body: { a: 1 } } };
    expect(renderTemplate('{{.Request.Method}} {{ .Request.URL.Path }} {{.Missing.Path}}!', view)).toBe('GET /x !');
    expect(renderTemplate('{{.Response.Body}}', view)).toBe('{"a":1}');
  });
});

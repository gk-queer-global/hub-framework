import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ConfigurationError, DEFAULT_LIFECYCLE, parseAggregateDescriptor } from '../../src/index.js';
import { parseAggregateDescriptorYaml } from '../../src/descriptor/yaml.js';
import { RESOURCE_DESCRIPTOR, RESOURCE_DESCRIPTOR_DOCUMENT } from '../support/fixtures.js';

const goExample = (name: string): string => readFileSync(new URL(`../../../example/recipe-app/aggregates/${name}`, import.meta.url), 'utf8');

describe('parseAggregateDescriptor', () => {
  it('reads the Resource descriptor with lifecycle, query and handler defaults', () => {
    expect(RESOURCE_DESCRIPTOR.name).toBe('resource');
    expect(RESOURCE_DESCRIPTOR.apiName).toBe('api');
    expect(RESOURCE_DESCRIPTOR.query).toEqual({ search: ['title', 'description'], filters: ['kind'] });
    const [handler] = RESOURCE_DESCRIPTOR.handlers;
    expect(handler?.methods).toEqual(['GET', 'POST']);
    expect(handler?.inbound[0]).toMatchObject({ name: 'RequestLogger', precedence: 1, execution: 'sync', onError: 'fail', enabled: true, mustFinish: true });
    expect(handler?.outbound[0]?.onError).toBe('log');
  });

  it.each([
    ['recipe.yaml', 'recipeApp'],
    ['chef.yaml', 'recipeApp'],
    ['smoke-forward.yaml', 'smokeApp'],
  ])('reads the Go hub example %s unchanged', (file, apiName) => {
    const descriptor = parseAggregateDescriptorYaml(goExample(file));
    expect(descriptor.apiName).toBe(apiName);
    expect(descriptor.lifecycle).toEqual(DEFAULT_LIFECYCLE);
    expect(descriptor.handlers.length).toBeGreaterThan(0);
  });

  it('normalizes the Go hub spellings of execution types and error policies', () => {
    const recipe = parseAggregateDescriptorYaml(goExample('recipe.yaml'));
    const steps = recipe.handlers.flatMap((handler) => [...handler.inbound, ...handler.outbound]);
    expect(new Set(steps.map((step) => step.execution))).toEqual(new Set(['sync']));
    expect(steps.find((step) => step.name === 'SearchRegistrar')?.onError).toBe('log');
    expect(steps.find((step) => step.name === 'ResponseBodyLogger')?.onError).toBe('ignore');
    expect(steps.find((step) => step.name === 'ResponseCodeLogger')?.precedence).toBe(32000);
  });

  it('reports every problem with its path', () => {
    let error: unknown;
    try {
      parseAggregateDescriptor({
        apiVersion: 'v1',
        specType: 'Schemas',
        spec: {
          name: 'x',
          isPublic: 'maybe',
          schemaName: 'X',
          schemaVersion: 'v1',
          query: { search: ['ti tle'] },
          handlers: [{ methods: ['FETCH'], inbound: [{ name: 'a', type: 'LogWriter', executionType: 'later', precedence: 1.5 }] }],
        },
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigurationError);
    const problems = (error as ConfigurationError).problems;
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('specType'),
        'spec.apiName: is required',
        'spec.isPublic: must be true or false',
        expect.stringContaining('spec.query.search[0]'),
        expect.stringContaining('"FETCH" is not an HTTP method'),
        expect.stringContaining('spec.handlers[0].inbound[0].executionType'),
        'spec.handlers[0].inbound[0].precedence: must be a whole number',
        'spec.handlers[0].target: is required',
      ]),
    );
  });

  it('lets a later handler win when two list the same method, like the Go hub', () => {
    const document = structuredClone(RESOURCE_DESCRIPTOR_DOCUMENT) as unknown as { spec: { handlers: unknown[] } };
    document.spec.handlers.push({ methods: ['GET'], target: { name: 'persistResource', type: 'Test' } });
    const descriptor = parseAggregateDescriptor(document);
    expect(descriptor.handlers).toHaveLength(2);
  });
});

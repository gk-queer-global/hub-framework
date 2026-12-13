import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StackConfigError, StackConfigLoader } from '../../src/stacks/stack-config.ts';
import { AdapterTypeRegistry, StackRegistry, UnknownStackError } from '../../src/stacks/stack-registry.ts';
import { ReferenceStack } from '../../src/reference/reference-stack.ts';

const YAML = `
stacks:
  a: { name: Go, adapter: go-hub, repo: ../.., ref: abc123, exclude: [evals] }
  b: { name: Worker, adapter: cloudflare-worker, repo: /abs/qg, ref: def456, submodules: [vendor/hub-framework] }
conformanceRunner: ../../conformance/runner
originalCases: ../../conformance/cases
`;

describe('StackConfigLoader', () => {
  it('resolves relative paths against the file and keeps absolute ones', () => {
    const config = new StackConfigLoader({}).parse(YAML, '/repo/evals/ai');
    assert.equal(config.stacks[0]!.repo, '/repo');
    assert.deepEqual(config.stacks[0]!.exclude, ['evals']);
    assert.equal(config.stacks[1]!.repo, '/abs/qg');
    assert.deepEqual(config.stacks[1]!.submodules, ['vendor/hub-framework']);
    assert.equal(config.originalCasesDir, '/repo/conformance/cases');
  });

  it('lets EVALS_REPO_<ID> override a repository path', () => {
    const config = new StackConfigLoader({ EVALS_REPO_B: '/elsewhere/qg' }).parse(YAML, '/repo/evals/ai');
    assert.equal(config.stacks[1]!.repo, '/elsewhere/qg');
  });

  it('refuses a stack without a ref', () => {
    assert.throws(() => new StackConfigLoader({}).parse('stacks: { a: { name: n, adapter: go-hub, repo: . } }\nconformanceRunner: r\noriginalCases: c\n', '/'), StackConfigError);
  });
});

describe('AdapterTypeRegistry and StackRegistry', () => {
  it('pick the adapter named in the config, and reject unknown names', () => {
    const types = new AdapterTypeRegistry().register('fake', ({ config }) => new ReferenceStack(config.id.value, []));
    const config = new StackConfigLoader({}).parse('stacks: { z: { name: n, adapter: fake, repo: ., ref: r } }\nconformanceRunner: r\noriginalCases: c\n', '/');
    const registry = StackRegistry.fromConfig(config, types, { run: async () => { throw new Error('unused'); } });
    assert.equal(registry.get('Z').id.value, 'z');
    assert.throws(() => registry.get('y'), UnknownStackError);
    const bad = new StackConfigLoader({}).parse('stacks: { z: { name: n, adapter: other, repo: ., ref: r } }\nconformanceRunner: r\noriginalCases: c\n', '/');
    assert.throws(() => StackRegistry.fromConfig(bad, types, { run: async () => { throw new Error('unused'); } }), UnknownStackError);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConfigError } from '../../src/config/config-reader.ts';
import { StackConfigLoader } from '../../src/config/stack-config-loader.ts';
import { TemplateString } from '../../src/config/template.ts';

const minimal = `
id: X
name: Example
adminToken: secret
server:
  run: exec ./server
  baseUrl: http://127.0.0.1:9000/
`;

describe('TemplateString', () => {
  it('replaces known names, keeps deferred ones and rejects unknown ones', () => {
    assert.equal(TemplateString.resolve('${A}/${B}', { A: 'x' }, new Set(['B'])), 'x/${B}');
    assert.throws(() => TemplateString.resolve('${C}', {}), /unknown variable \$\{C\}/);
  });
});

describe('StackConfigLoader', () => {
  it('fills defaults for a minimal stack', () => {
    const stack = new StackConfigLoader({}).parse(minimal);
    assert.equal(stack.id, 'X');
    assert.equal(stack.baseUrl, 'http://127.0.0.1:9000');
    assert.equal(stack.server.healthPath, '/health');
    assert.deepEqual(stack.build, []);
    assert.equal(stack.pageRoute, undefined);
    assert.deepEqual(stack.annotations('cold-start'), []);
  });

  it('resolves file variables, lets the environment override them, and keeps deferred names', () => {
    const yaml = `
variables:
  ROOT: /default
  BIN: \${ROOT}/bin
id: X
name: Example
adminToken: t
server: { run: "exec \${BIN}/s", baseUrl: "http://127.0.0.1:1", cwd: "\${ROOT}" }
size:
  - { key: k, label: L, kind: file, path: "\${WORK_DIR}/out" }
`;
    const fromFile = new StackConfigLoader({}).parse(yaml);
    assert.equal(fromFile.server.run, 'exec /default/bin/s');
    assert.equal(fromFile.size[0]!.path, '${WORK_DIR}/out');
    const overridden = new StackConfigLoader({ ROOT: '/env' }).parse(yaml);
    assert.equal(overridden.server.cwd, '/env');
    assert.equal(overridden.server.run, 'exec /env/bin/s');
  });

  it('names the field when a value is missing or wrong', () => {
    assert.throws(() => new StackConfigLoader({}).parse('id: X\nname: N\nadminToken: t\n'), (e: unknown) => e instanceof ConfigError && e.path === 'stack.server');
    assert.throws(
      () => new StackConfigLoader({}).parse(`${minimal}size:\n  - { key: k, label: L, kind: zip, path: p }\n`),
      /stack\.size\[0\]\.kind: must be one of file, gzip-file, gzip-glob; got zip/,
    );
    assert.throws(() => new StackConfigLoader({}).parse(`${minimal}build:\n  - { run: "\${NOPE}" }\n`), /stack\.build\[0\]\.run: unknown variable/);
  });

  it('rejects a bad base URL, an empty token and a bad id', () => {
    assert.throws(() => new StackConfigLoader({}).parse(minimal.replace('http://127.0.0.1:9000/', 'not a url')), /not a URL/);
    assert.throws(() => new StackConfigLoader({}).parse(minimal.replace('secret', '""')), /must not be empty/);
    assert.throws(() => new StackConfigLoader({}).parse(minimal.replace('id: X', 'id: "a b"')), /stack id/);
  });

  it('reads test suites, setup parts, annotations and version probes', () => {
    const stack = new StackConfigLoader({}).parse(`${minimal}
testSuites:
  - { name: unit, layer: unit, run: "npm test", parser: vitest-json }
setup:
  - label: part
    steps: [{ run: "git clone x", cwd: "\${SETUP_DIR}" }]
    start: { run: "exec s", baseUrl: "http://127.0.0.1:2" }
annotations:
  cold-start: [one, two]
versionProbes:
  - { tool: go, run: go version }
`);
    assert.equal(stack.testSuites[0]!.parser, 'vitest-json');
    assert.equal(stack.testSuites[0]!.command.run, 'npm test');
    assert.equal(stack.setup[0]!.steps[0]!.cwd, '${SETUP_DIR}');
    assert.equal(stack.setup[0]!.start!.baseUrl, 'http://127.0.0.1:2');
    assert.deepEqual(stack.annotations('cold-start'), ['one', 'two']);
    assert.deepEqual(stack.versionProbes, [{ tool: 'go', cwd: '.', run: 'go version' }]);
  });

  it('loads both shipped stack descriptions', async () => {
    const dir = fileURLToPath(new URL('../../stacks/', import.meta.url));
    const loader = new StackConfigLoader({});
    const a = await loader.loadFile(`${dir}a-go-hub.yaml`);
    const b = await loader.loadFile(`${dir}b-react-router-workers.yaml`);
    assert.equal(a.id, 'A');
    assert.equal(b.id, 'B');
    assert.ok(a.testSuites.length > 0 && b.testSuites.length > 0);
    assert.ok(b.annotations('cold-start').some((n) => n.includes('NOT the production cold start')));
  });
});

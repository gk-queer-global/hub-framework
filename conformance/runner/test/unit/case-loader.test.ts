import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CaseFormatError, CaseLoader } from '../../src/case-loader.ts';

const loader = new CaseLoader();

describe('CaseLoader', () => {
  it('parses a case and defaults auth to none', () => {
    const parsed = loader.parse('name: n\nsteps:\n  - name: s\n    request: { method: get, path: /x }\n    expect: { status: 200 }\n', 'f.yaml');
    assert.equal(parsed.steps[0]?.request.method, 'GET');
    assert.equal(parsed.steps[0]?.request.auth, 'none');
  });

  it('rejects bad shapes with the file name in the message', () => {
    assert.throws(() => loader.parse('name: n\nsteps: []\n', 'bad.yaml'), (error: unknown) => error instanceof CaseFormatError && /bad\.yaml/.test(error.message));
    assert.throws(() => loader.parse('name: n\nsteps:\n  - name: s\n    request: { method: TRACE, path: /x }\n    expect: { status: 200 }\n', 'f.yaml'), /not supported/);
    assert.throws(() => loader.parse('name: n\nsteps:\n  - name: s\n    request: { method: GET, path: /x, auth: root }\n    expect: { status: 200 }\n', 'f.yaml'), /auth/);
    assert.throws(() => loader.parse('name: n\nsteps:\n  - name: s\n    request: { method: GET, path: /x }\n    expect: { status: "200" }\n', 'f.yaml'), /status/);
  });

  it('loads every shipped case file', async () => {
    const cases = await loader.loadDirectory(fileURLToPath(new URL('../../../cases', import.meta.url)));
    assert.ok(cases.length >= 9);
    assert.deepEqual(cases.map((c) => c.file), [...cases.map((c) => c.file)].sort());
  });
});

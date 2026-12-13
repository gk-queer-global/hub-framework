import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { StaticSiteServer } from '../../src/adapters/static-site-server.ts';
import { BuiltinLineCounter } from '../../src/measurements/maintenance/line-counter.ts';
import { SourceFileSelector } from '../../src/measurements/maintenance/source-file-selector.ts';
import { ArtifactSizer } from '../../src/measurements/size.ts';

let dir = '';
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'stack-eval-files-'));
  await mkdir(join(dir, 'src/sub'), { recursive: true });
  await mkdir(join(dir, 'node_modules/dep'), { recursive: true });
  await writeFile(join(dir, 'src/a.ts'), 'export const a = 1;\n// note\n\nexport const b = 2;\n');
  await writeFile(join(dir, 'src/a.test.ts'), 'test();\n');
  await writeFile(join(dir, 'src/sub/c.ts'), 'x();\n');
  await writeFile(join(dir, 'node_modules/dep/index.ts'), 'ignored();\n');
  await writeFile(join(dir, 'config.json'), '{}\n');
  await writeFile(join(dir, 'index.html'), '<html>home</html>');
});

describe('ArtifactSizer', () => {
  it('sums raw and per-file gzip -9 sizes of matching files', async () => {
    const size = await new ArtifactSizer().measure({ key: 'k', label: 'l', kind: 'gzip-glob', path: dir, include: ['src/**/*.ts'], prepare: [] });
    assert.equal(size.files, 3);
    const expected = ['src/a.ts', 'src/a.test.ts', 'src/sub/c.ts'];
    const { readFile } = await import('node:fs/promises');
    let raw = 0;
    let gz = 0;
    for (const f of expected) { const b = await readFile(join(dir, f)); raw += b.length; gz += gzipSync(b, { level: 9 }).length; }
    assert.equal(size.rawBytes, raw);
    assert.equal(size.gzipBytes, gz);
  });

  it('a plain file has no gzip figure; an empty glob is an error', async () => {
    assert.equal((await new ArtifactSizer().measure({ key: 'k', label: 'l', kind: 'file', path: join(dir, 'config.json'), include: [], prepare: [] })).gzipBytes, null);
    await assert.rejects(new ArtifactSizer().measure({ key: 'k', label: 'l', kind: 'gzip-glob', path: dir, include: ['*.wasm'], prepare: [] }), /no files match/);
  });
});

describe('SourceFileSelector with the built-in counter', () => {
  it('puts each file in one category (tests first) and skips node_modules', async () => {
    const files = await new SourceFileSelector().select([{ label: 'all', root: dir, categories: { source: ['**/*.ts'], tests: ['**/*.test.ts'], config: ['*.json'] }, exclude: [] }]);
    assert.deepEqual(files.tests, [join(dir, 'src/a.test.ts')]);
    assert.deepEqual(files.source, [join(dir, 'src/a.ts'), join(dir, 'src/sub/c.ts')]);
    assert.deepEqual(files.config, [join(dir, 'config.json')]);
    const counted = await new BuiltinLineCounter().count(files.source);
    assert.deepEqual(counted.map((f) => [f.code, f.comment, f.blank]), [[2, 1, 1], [1, 0, 0]]);
  });

  it('honours excludes and does not count a file twice across roots', async () => {
    const roots = [
      { label: 'one', root: dir, categories: { source: ['src/**/*.ts'], tests: [], config: [] }, exclude: ['src/sub/**'] },
      { label: 'two', root: dir, categories: { source: ['src/**/*.ts'], tests: [], config: [] }, exclude: [] },
    ];
    const parts = await new SourceFileSelector().selectByRoot(roots);
    assert.equal(parts[0]!.files.source.length, 2);
    assert.deepEqual(parts[1]!.files.source, [join(dir, 'src/sub/c.ts')]);
  });
});

describe('StaticSiteServer', () => {
  let site: StaticSiteServer;
  let url = '';
  before(async () => { site = new StaticSiteServer(dir); url = await site.start(0); });
  after(() => site.stop());

  it('serves files, falls back to index.html for app routes, and answers /health', async () => {
    assert.equal(await (await fetch(`${url}/config.json`)).text(), '{}\n');
    const page = await fetch(`${url}/resources/123`);
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(await page.text(), '<html>home</html>');
    assert.equal((await fetch(`${url}/health`)).status, 200);
  });

  it('never serves files outside its root', async () => {
    const response = await fetch(`${url}/..%2f..%2fetc%2fpasswd`);
    const text = await response.text();
    assert.doesNotMatch(text, /root:/);
  });
});

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hubDescriptors } from '../../src/vite/index.js';

const context = { watched: [] as string[], addWatchFile(id: string) { this.watched.push(id); } };

describe('hubDescriptors Vite plugin', () => {
  const directory = mkdtempSync(join(tmpdir(), 'hub-edge-'));

  it('turns *.aggregate.yaml into a checked JSON module and watches the file', async () => {
    const file = join(directory, 'thing.aggregate.yaml');
    writeFileSync(
      file,
      'apiVersion: v1\nspecType: Aggregate\nspec:\n  name: thing\n  apiName: api\n  schemaName: Thing\n  schemaVersion: v1\n  handlers:\n    - methods: [GET]\n      target: { name: t, type: Noop }\n',
    );
    const code = await hubDescriptors().load.call(context, `${file}?import`);
    expect(code).toMatch(/^export default \{/u);
    expect(JSON.parse((code as string).replace(/^export default /u, '').replace(/;$/u, ''))).toMatchObject({ spec: { name: 'thing' } });
    expect(context.watched).toContain(file);
  });

  it('ignores other files and fails the build on a broken descriptor', async () => {
    expect(await hubDescriptors().load.call(context, join(directory, 'other.yaml'))).toBeUndefined();
    const broken = join(directory, 'broken.aggregate.yaml');
    writeFileSync(broken, 'apiVersion: v1\nspecType: Aggregate\nspec: {}\n');
    await expect(hubDescriptors().load.call(context, broken)).rejects.toThrow(/invalid aggregate descriptor/u);
  });
});

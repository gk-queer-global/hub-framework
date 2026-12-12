import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CaseLoader, ConformanceRunner, FetchHttpClient, TextReporter } from '../../src/index.ts';
import type { ConformanceCase } from '../../src/model.ts';
import { type Faults, ReferenceServer } from '../support/reference-server.ts';

const casesDir = fileURLToPath(new URL('../../../cases', import.meta.url));
let cases: ConformanceCase[];

const runAgainst = async (faults: Faults) => {
  const server = new ReferenceServer('test-admin-token', faults);
  const baseUrl = await server.start();
  try {
    return await new ConformanceRunner(new FetchHttpClient(), { baseUrl, adminToken: 'test-admin-token' }).run(cases);
  } finally {
    await server.stop();
  }
};

describe('conformance cases against the in-memory reference server', () => {
  before(async () => { cases = await new CaseLoader().loadDirectory(casesDir); });

  it('every case passes against a correct implementation', async () => {
    const report = await runAgainst({});
    assert.equal(report.failed, 0, new TextReporter().format(report));
  });

  it('can run twice against the same data (cases are isolated by RUN_ID)', async () => {
    const server = new ReferenceServer('t0ken');
    const baseUrl = await server.start();
    try {
      for (let i = 0; i < 2; i += 1) {
        const report = await new ConformanceRunner(new FetchHttpClient(), { baseUrl, adminToken: 't0ken' }).run(cases);
        assert.equal(report.failed, 0, new TextReporter().format(report));
      }
    } finally {
      await server.stop();
    }
  });

  for (const [fault, expectedFailingFile] of [
    ['publicCanReadPending', '02-submit-pending.yaml'],
    ['allowWrongToken', '06-admin-auth.yaml'],
    ['oldestFirst', '08-search-and-filter.yaml'],
  ] as const) {
    it(`catches the ${fault} bug`, async () => {
      const report = await runAgainst({ [fault]: true });
      const failing = report.cases.filter((c) => !c.passed).map((c) => c.file);
      assert.ok(failing.includes(expectedFailingFile), `expected ${expectedFailingFile} to fail, failing: ${failing.join(', ')}`);
    });
  }
});

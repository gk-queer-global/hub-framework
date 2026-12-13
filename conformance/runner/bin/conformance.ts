#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { CaseLoader, ConformanceRunner, FetchHttpClient, JsonReportWriter, TextReporter } from '../src/index.ts';

const { values } = parseArgs({
  options: {
    'base-url': { type: 'string' },
    cases: { type: 'string', default: new URL('../../cases', import.meta.url).pathname },
    report: { type: 'string' },
    'run-id': { type: 'string' },
  },
});

const baseUrl = values['base-url'];
const adminToken = process.env.ADMIN_TOKEN ?? '';
if (!baseUrl || adminToken === '') {
  console.error('usage: ADMIN_TOKEN=... conformance.ts --base-url <url> [--cases <dir>] [--report <file>]');
  process.exit(2);
}

const cases = await new CaseLoader().loadDirectory(values.cases!);
const runner = new ConformanceRunner(new FetchHttpClient(), {
  baseUrl,
  adminToken,
  environment: process.env,
  runId: values['run-id'],
});
const report = await runner.run(cases);
console.log(new TextReporter().format(report));
if (values.report) await new JsonReportWriter().write(report, values.report);
process.exit(report.failed === 0 ? 0 : 1);

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Metrics } from '../../src/domain/metric-factory.ts';
import { type EvaluationResult, StackOutcomes } from '../../src/domain/results.ts';
import { MarkdownReportRenderer } from '../../src/report/markdown-report-renderer.ts';
import { ValueFormatter } from '../../src/report/value-formatter.ts';

const result = (): EvaluationResult => ({
  startedAt: '2026-12-13T01:00:00.000Z',
  finishedAt: '2026-12-13T02:00:00.000Z',
  profile: 'full',
  settings: { load: { durationSeconds: 10 } },
  environment: { cpuModel: 'Test CPU', cpuCount: 4, memoryGiB: 15.6, os: 'Linux 6', versions: { node: 'v22', go: 'go1.27' } },
  stacks: [{ id: 'A', name: 'Stack A', description: 'first' }, { id: 'B', name: 'Stack B', description: 'second | piped' }],
  measurements: [
    {
      id: 'cold-start', title: 'Cold start', method: 'Spawn to health.', sources: [{ title: 'Src', url: 'https://example.org' }], notes: ['general note'], durationMs: 1,
      stacks: {
        A: StackOutcomes.ok([Metrics.sampled('median', 'Median', 'ms', [10, 12, 11]), Metrics.value('runs', 'Runs', 'runs', 3)], ['a note']),
        B: StackOutcomes.ok([Metrics.sampled('median', 'Median', 'ms', [1500, 1700, 1600]), Metrics.value('extra', 'Only B', 'x', 'text')]),
      },
    },
    {
      id: 'security', title: 'Security', method: 'Scans.', sources: [], notes: [], durationMs: 1,
      stacks: { A: StackOutcomes.skipped('nothing to scan'), B: StackOutcomes.failed(new Error('boom')) },
    },
  ],
  caveats: ['Single machine.'],
});

describe('ValueFormatter', () => {
  it('scales decimals to magnitude', () => {
    assert.equal(ValueFormatter.number(0.12345), '0.123');
    assert.equal(ValueFormatter.number(3.14159), '3.14');
    assert.equal(ValueFormatter.number(31.4159), '31.4');
    assert.equal(ValueFormatter.number(31415.9), '31,416');
    assert.equal(ValueFormatter.number(42), '42');
  });

  it('shows median and spread for repeated values, a dash for missing ones', () => {
    assert.equal(ValueFormatter.metric(Metrics.sampled('k', 'l', 'u', [1, 3, 2])), '2 (1–3)');
    assert.equal(ValueFormatter.metric(Metrics.sampled('k', 'l', 'u', [5])), '5');
    assert.equal(ValueFormatter.metric(undefined), '—');
    assert.equal(ValueFormatter.metric(Metrics.value('k', 'l', 'u', null)), '—');
  });

  it('escapes pipes and line breaks for table cells', () => {
    assert.equal(ValueFormatter.cell('a|b\nc'), 'a\\|b<br>c');
  });
});

describe('MarkdownReportRenderer', () => {
  const md = new MarkdownReportRenderer({ 'cold-start': ['median'] }).render(result());

  it('puts the stacks side by side, one row per metric key', () => {
    assert.match(md, /\| Metric \| Unit \| A \| B \|/);
    assert.match(md, /\| Median \| ms \| 11 \(10–12\) \| 1,600 \(1,500–1,700\) \|/);
    assert.match(md, /\| Only B \| x \| — \| text \|/);
  });

  it('shows a status row when a stack was skipped or failed', () => {
    assert.match(md, /\| Status \| \| skipped: nothing to scan \| failed: boom \|/);
  });

  it('lists environment, headline, notes, sources and caveats', () => {
    assert.match(md, /\| CPU \| Test CPU, 4 vCPU \|/);
    assert.match(md, /\| go \| go1\.27 \|/);
    assert.match(md, /## Headline numbers[\s\S]*\| Cold start \| Median \| ms \| 11 \(10–12\) \| 1,600/);
    assert.match(md, /- general note/);
    assert.match(md, /- \*\*A:\*\* a note/);
    assert.match(md, /Sources: \[Src\]\(https:\/\/example\.org\)/);
    assert.match(md, /## Caveats\n\n- Single machine\./);
    assert.match(md, /second \\\| piped/);
  });

  it('explains the median (min-max) notation only where repetitions exist', () => {
    const coldStart = md.slice(md.indexOf('## Cold start'), md.indexOf('## Security'));
    assert.match(coldStart, /Values: median \(min–max\)/);
    assert.doesNotMatch(md.slice(md.indexOf('## Security')), /Values: median/);
  });
});

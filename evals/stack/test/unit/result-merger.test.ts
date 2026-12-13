import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Metrics } from '../../src/domain/metric-factory.ts';
import { type EvaluationResult, type MeasurementReport, StackOutcomes } from '../../src/domain/results.ts';
import { ResultMerger } from '../../src/report/result-merger.ts';

const measurement = (id: string, value: number): MeasurementReport => ({
  id, title: id, method: 'm', sources: [], notes: [], durationMs: 0, stacks: { A: StackOutcomes.ok([Metrics.value('k', 'K', '', value)]) },
});
const result = (measurements: MeasurementReport[], startedAt = 't0'): EvaluationResult => ({
  startedAt, finishedAt: `${startedAt}-end`, profile: 'full', settings: {}, environment: { cpuModel: '', cpuCount: 1, memoryGiB: 1, os: '', versions: {} },
  stacks: [{ id: 'A', name: 'A', description: '' }], measurements, caveats: [],
});

describe('ResultMerger', () => {
  it('replaces re-measured ids in place, appends new ones and records amendments', () => {
    const merged = new ResultMerger().merge(result([measurement('size', 1), measurement('security', 2)]), result([measurement('security', 3), measurement('extra', 4)], 't1'));
    assert.deepEqual(merged.measurements.map((m) => [m.id, m.stacks.A!.metrics[0]!.value]), [['size', 1], ['security', 3], ['extra', 4]]);
    assert.equal(merged.startedAt, 't0');
    assert.deepEqual(merged.amendments, [
      'security re-measured in a separate run (t1 to t1-end, profile full).',
      'extra re-measured in a separate run (t1 to t1-end, profile full).',
    ]);
  });

  it('refuses to merge results for different stacks', () => {
    const other = { ...result([]), stacks: [{ id: 'B', name: 'B', description: '' }] };
    assert.throws(() => new ResultMerger().merge(result([]), other), /stacks differ/);
  });
});

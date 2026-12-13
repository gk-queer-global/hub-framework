import type { EvaluationResult, MeasurementReport } from '../domain/results.ts';

/**
 * Folds a partial re-run (some measurements measured again) into an earlier
 * full result: re-measured ids replace the old ones in place, new ids are
 * appended, and each replacement is recorded in `amendments` so the report
 * says what was measured later than the rest.
 */
export class ResultMerger {
  merge(base: EvaluationResult, update: EvaluationResult): EvaluationResult {
    const baseStacks = base.stacks.map((s) => s.id).join(',');
    const updateStacks = update.stacks.map((s) => s.id).join(',');
    if (baseStacks !== updateStacks) throw new Error(`stacks differ: base has ${baseStacks}, update has ${updateStacks}`);
    const replaced = new Map<string, MeasurementReport>(update.measurements.map((m) => [m.id, m]));
    const measurements = base.measurements.map((m) => replaced.get(m.id) ?? m);
    for (const m of update.measurements) if (!base.measurements.some((b) => b.id === m.id)) measurements.push(m);
    const amendments = [
      ...(base.amendments ?? []),
      ...update.measurements.map((m) => `${m.id} re-measured in a separate run (${update.startedAt} to ${update.finishedAt}, profile ${update.profile}).`),
    ];
    return { ...base, measurements, amendments };
  }
}

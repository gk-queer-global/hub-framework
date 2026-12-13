import { Metrics } from '../domain/metric-factory.ts';
import { Sample } from '../domain/sample.ts';
import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import { CommandSteps } from './command-steps.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';

/** Time from spawning the server process to its first 200 on the health path. */
export class ColdStartMeasurement implements Measurement {
  readonly id = 'cold-start';
  readonly title = 'Cold start (local process spawn to first 200 on /health)';
  readonly phase = 'cold' as const;
  readonly method = 'Before each run the stack\'s reset commands give it an empty, migrated database (not timed). The clock starts when the start command is spawned and stops at the first 200 from the health path, polled every 5 ms. Already-built artifacts are used; no build is timed.';
  readonly sources = [{ title: 'Hyndman and Fan (1996), Sample quantiles in statistical packages (nearest-rank p90)', url: 'https://doi.org/10.1080/00031305.1996.10473566' }];
  readonly notes = ['Measured on this machine. For a serverless stack the local dev server\'s start-up is not the production cold start; see the stack notes.'];

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const steps = new CommandSteps(context.commands);
    const timings: number[] = [];
    for (let run = 0; run < context.settings.coldStartRuns; run += 1) {
      await steps.runAll(stack.reset);
      const server = await context.supervisor.start(stack.server, { pollIntervalMs: 5 });
      timings.push(server.readyAfterMs);
      await server.stop();
    }
    return StackOutcomes.ok(
      [
        Metrics.sampled('median', 'Spawn to first 200 (median)', 'ms', timings),
        Metrics.value('p90', 'Spawn to first 200 (p90, nearest rank)', 'ms', timings.length ? new Sample(timings).quantile(0.9) : null),
        Metrics.value('runs', 'Runs', 'runs', timings.length),
      ],
      stack.annotations(this.id),
      { timingsMs: timings },
    );
  }
}

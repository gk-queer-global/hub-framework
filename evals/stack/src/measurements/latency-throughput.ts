import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { LoadModel } from '../ports/load-generator.ts';
import { LoadSeries } from './load-series.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';
import { API_ENDPOINTS, type EndpointDefinition } from './request-plans.ts';

/** Fixed-rate and max-throughput load on the four API endpoints. */
export class LatencyThroughputMeasurement implements Measurement {
  readonly id = 'latency-throughput';
  readonly title = 'API latency and throughput';
  readonly phase = 'live' as const;
  readonly method = [
    'Each endpoint gets two load models with identical settings on both stacks.',
    'Max throughput: autocannon, closed model (fixed connections, each sends again as soon as it is answered); latency is service time at saturation.',
    'Fixed rate: the package\'s open-model generator sends at a constant rate and measures each latency from the request\'s intended send time, so queueing delay is not hidden (coordinated omission corrected, as wrk2 does).',
    'One warm-up run per endpoint and model is discarded; values are the median of the repetitions with (min-max) spread.',
    'List and search pin the page size with ?limit= (the profile\'s listLimit, 50 in both shipped profiles) because the stacks differ in their default page size.',
  ].join(' ');
  readonly sources = [
    { title: 'Gil Tene, "How NOT to Measure Latency" (coordinated omission)', url: 'https://www.infoq.com/presentations/latency-response-time/' },
    { title: 'wrk2 README, constant-throughput load and latency correction', url: 'https://github.com/giltene/wrk2' },
    { title: 'autocannon', url: 'https://github.com/mcollina/autocannon' },
    { title: 'HdrHistogram', url: 'https://hdrhistogram.github.io/HdrHistogram/' },
  ];
  readonly notes: readonly string[] = [];
  readonly #endpoints: readonly EndpointDefinition[];

  constructor(endpoints: readonly EndpointDefinition[] = API_ENDPOINTS) {
    this.#endpoints = endpoints;
  }

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const live = context.live;
    if (!live) throw new Error('latency-throughput needs a live server');
    const load = context.settings.load;
    const series = new LoadSeries(load);
    const metrics = [];
    const detail: Record<string, unknown> = {};
    for (const endpoint of this.#endpoints) {
      for (const model of ['fixed-rate', 'max-throughput'] as const satisfies readonly LoadModel[]) {
        const generator = context.loadGenerators[model];
        const rate = model === 'fixed-rate' ? (endpoint.kind === 'write' ? load.writeRatePerSecond : load.readRatePerSecond) : undefined;
        const modelLabel = model === 'fixed-rate' ? `fixed ${rate} req/s` : `max throughput, ${load.connections} conns`;
        context.log(`  ${stack.id} ${endpoint.key} ${modelLabel}`);
        const result = await series.run(generator, stack.baseUrl, endpoint.plan(live.fixture, load.listLimit), `${endpoint.key}.${model}`, `${endpoint.label} [${modelLabel}]`, rate);
        metrics.push(...result.metrics);
        detail[`${endpoint.key}.${model}`] = result.runs;
      }
    }
    return StackOutcomes.ok(metrics, stack.annotations(this.id), detail);
  }
}

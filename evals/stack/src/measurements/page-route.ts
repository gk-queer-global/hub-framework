import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { RunningServer } from '../ports/process-supervisor.ts';
import { LoadSeries } from './load-series.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';
import { FixedRequestPlan } from './request-plans.ts';

/** Load on one HTML page route per stack. Not like-for-like across stacks; the report says so. */
export class PageRouteMeasurement implements Measurement {
  readonly id = 'page-route';
  readonly title = 'Page route (NOT like-for-like)';
  readonly phase = 'live' as const;
  readonly method = 'Same load models and settings as the API table, on the page route each stack declares. A page served as a static shell and a server-rendered page with data do different work, so compare these only with that in mind.';
  readonly sources = [{ title: 'Gil Tene, "How NOT to Measure Latency"', url: 'https://www.infoq.com/presentations/latency-response-time/' }];
  readonly notes = ['Not like-for-like: read each stack\'s note for what its page does.'];

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const page = stack.pageRoute;
    if (!page) return StackOutcomes.skipped('stack declares no page route');
    let pageServer: RunningServer | undefined;
    try {
      if (page.server) pageServer = await context.supervisor.start(page.server);
      const baseUrl = page.server?.baseUrl ?? stack.baseUrl;
      const load = context.settings.load;
      const series = new LoadSeries(load);
      const plan = new FixedRequestPlan('page', { method: 'GET', path: page.path, headers: { accept: 'text/html' } });
      const fixed = await series.run(context.loadGenerators['fixed-rate'], baseUrl, plan, 'page.fixed-rate', `GET ${page.path} [fixed ${load.readRatePerSecond} req/s]`, load.readRatePerSecond);
      const max = await series.run(context.loadGenerators['max-throughput'], baseUrl, plan, 'page.max-throughput', `GET ${page.path} [max throughput, ${load.connections} conns]`);
      return StackOutcomes.ok([...fixed.metrics, ...max.metrics], [page.label, ...stack.annotations(this.id)], { fixed: fixed.runs, max: max.runs });
    } finally {
      await pageServer?.stop();
    }
  }
}

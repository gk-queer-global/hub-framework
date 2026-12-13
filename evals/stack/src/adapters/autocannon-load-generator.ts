import autocannon from 'autocannon';
import { LatencyRecorder } from '../domain/latency.ts';
import type { LoadGenerator, LoadRunResult, LoadRunSpec } from '../ports/load-generator.ts';

/**
 * Closed-model (max-throughput) runs with autocannon: N connections each send
 * the next request as soon as the previous answer arrives. Latency here is
 * service time under saturation; it is not a coordinated-omission-free
 * number because there is no intended send schedule (see README).
 *
 * Every response time is also recorded in our own HDR histogram, because
 * autocannon's summary has no p95.
 */
export class AutocannonLoadGenerator implements LoadGenerator {
  readonly name = 'autocannon (closed model)';
  readonly model = 'max-throughput' as const;

  async run(spec: LoadRunSpec): Promise<LoadRunResult> {
    let index = 0;
    const first = spec.plan.request(0);
    const recorder = new LatencyRecorder();
    const statusCounts: Record<string, number> = {};
    let unexpected = 0;
    // Without a callback autocannon returns its event-emitting instance, which is also a promise of the result.
    const instance = autocannon({
      url: spec.baseUrl,
      connections: spec.connections,
      duration: spec.durationSeconds,
      timeout: 10,
      requests: [{
        method: first.method as autocannon.Request['method'],
        path: first.path,
        setupRequest: (request: autocannon.Request) => {
          const next = spec.plan.request(index++);
          return { ...request, method: next.method as autocannon.Request['method'], path: next.path, headers: { ...next.headers }, body: next.body };
        },
      }],
    }) as unknown as autocannon.Instance & PromiseLike<autocannon.Result>;
    instance.on('response', (_client: unknown, statusCode: number, _bytes: number, responseTime: number) => {
      statusCounts[statusCode] = (statusCounts[statusCode] ?? 0) + 1;
      if (statusCode !== spec.plan.expectedStatus) unexpected += 1;
      recorder.record(responseTime);
    });
    const result = await instance;
    const completed = recorder.count;
    const transportErrors = result.errors + result.timeouts;
    return {
      generator: this.name,
      durationSeconds: result.duration,
      sent: completed + transportErrors,
      completed,
      throughput: completed / result.duration,
      errors: unexpected + transportErrors,
      statusCounts,
      latency: recorder.summary(),
    };
  }
}

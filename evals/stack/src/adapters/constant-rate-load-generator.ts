import { Agent, request as httpRequest } from 'node:http';
import { LatencyRecorder } from '../domain/latency.ts';
import type { LoadGenerator, LoadRunResult, LoadRunSpec } from '../ports/load-generator.ts';
import { ArrivalSchedule } from './arrival-schedule.ts';

/**
 * Open-model (fixed-rate) runs: request i is due at start + i / rate whether
 * or not earlier requests have answered, and its latency is measured from
 * that intended time (the correction Gil Tene describes for coordinated
 * omission, as in wrk2). A slow server therefore shows its queueing delay
 * instead of hiding it. Latency from the actual send time is kept as
 * `serviceLatency` for comparison.
 */
export class ConstantRateLoadGenerator implements LoadGenerator {
  readonly name = 'built-in constant-rate generator (open model, intended-time latency)';
  readonly model = 'fixed-rate' as const;
  readonly #drainTimeoutMs: number;

  constructor(options: { drainTimeoutMs?: number } = {}) {
    this.#drainTimeoutMs = options.drainTimeoutMs ?? 10_000;
  }

  async run(spec: LoadRunSpec): Promise<LoadRunResult> {
    if (!spec.ratePerSecond || spec.ratePerSecond <= 0) throw new RangeError('fixed-rate runs need ratePerSecond > 0');
    const schedule = new ArrivalSchedule(spec.ratePerSecond, spec.durationSeconds);
    const agent = new Agent({ keepAlive: true, maxSockets: spec.connections });
    const base = new URL(spec.baseUrl);
    const corrected = new LatencyRecorder();
    const service = new LatencyRecorder();
    const statusCounts: Record<string, number> = {};
    let errors = 0;
    let sent = 0;
    let inFlight = 0;
    let completed = 0;
    let onIdle: (() => void) | undefined;

    const send = (index: number, intendedAt: number) => {
      const planned = spec.plan.request(index);
      sent += 1;
      inFlight += 1;
      const sentAt = performance.now();
      const finish = (status: number | 'error') => {
        inFlight -= 1;
        const doneAt = performance.now();
        if (status === 'error') {
          errors += 1;
          statusCounts.error = (statusCounts.error ?? 0) + 1;
        } else {
          completed += 1;
          statusCounts[status] = (statusCounts[status] ?? 0) + 1;
          if (status !== spec.plan.expectedStatus) errors += 1;
          corrected.record(doneAt - intendedAt);
          service.record(doneAt - sentAt);
        }
        if (inFlight === 0) onIdle?.();
      };
      const headers: Record<string, string> = { ...planned.headers };
      if (planned.body !== undefined) headers['content-length'] = String(Buffer.byteLength(planned.body));
      const req = httpRequest({ agent, host: base.hostname, port: base.port, method: planned.method, path: planned.path, headers, timeout: 10_000 }, (res) => {
        res.on('data', () => {});
        res.on('end', () => finish(res.statusCode ?? 0));
        res.on('error', () => finish('error'));
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', () => finish('error'));
      req.end(planned.body);
    };

    const startedAt = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        const elapsedMs = performance.now() - startedAt;
        for (const due of schedule.dueUntil(elapsedMs)) send(due.index, startedAt + due.offsetMs);
        if (schedule.isExhausted) resolve();
        else setTimeout(tick, 1);
      };
      tick();
    });
    const measuredSeconds = (performance.now() - startedAt) / 1000;
    if (inFlight > 0) {
      await Promise.race([new Promise<void>((r) => { onIdle = r; }), new Promise((r) => setTimeout(r, this.#drainTimeoutMs))]);
    }
    const unfinished = inFlight;
    agent.destroy();
    return {
      generator: this.name,
      durationSeconds: measuredSeconds,
      sent,
      completed,
      throughput: completed / measuredSeconds,
      errors: errors + unfinished,
      statusCounts: unfinished > 0 ? { ...statusCounts, unfinished } : statusCounts,
      latency: corrected.summary(),
      serviceLatency: service.summary(),
    };
  }
}

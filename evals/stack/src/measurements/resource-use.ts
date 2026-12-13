import { Metrics } from '../domain/metric-factory.ts';
import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';
import { MemoryProfile, type Window } from './memory-profile.ts';
import { FixedRequestPlan } from './request-plans.ts';

const MIB = 1024 * 1024;

/** Resident memory (RSS) of the server's processes, idle and under sustained load. */
export class ResourceUseMeasurement implements Measurement {
  readonly id = 'resource-use';
  readonly title = 'Resource use of the server processes (memory and CPU)';
  readonly phase = 'live' as const;
  readonly method = 'VmRSS of every process in the server\'s process tree is read from /proc every sample interval: first while idle (after the fixture load), then during a max-throughput run on GET /api/resource. Peak is the highest sample; steady is the median of the second half of the load window. CPU is user + system time from /proc/<pid>/stat over the load window, in cores (1.0 = one vCPU busy). Each process role is reported separately.';
  readonly sources = [{ title: 'proc(5), /proc/<pid>/status VmRSS', url: 'https://man7.org/linux/man-pages/man5/proc.5.html' }];
  readonly notes = ['RSS counts shared pages in every process that maps them, so a sum over processes can over-count.'];

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const live = context.live;
    if (!live) throw new Error('resource-use needs a live server');
    const settings = context.settings.resourceUse;
    const profile = new MemoryProfile(stack.processRoles);
    const sampleFor = async (window: Window, seconds: number, during?: Promise<unknown>) => {
      const until = performance.now() + seconds * 1000;
      let done = false;
      during?.finally(() => { done = true; });
      while (during ? !done : performance.now() < until) {
        profile.add(window, performance.now(), await context.sampler.tree(live.server.pid));
        await new Promise((r) => setTimeout(r, settings.sampleIntervalMs));
      }
    };
    await sampleFor('idle', settings.idleSeconds);
    const plan = new FixedRequestPlan('list', { method: 'GET', path: `/api/resource?limit=${context.settings.load.listLimit}` });
    const loadRun = context.loadGenerators['max-throughput'].run({ baseUrl: stack.baseUrl, plan, connections: context.settings.load.connections, durationSeconds: settings.loadSeconds });
    await sampleFor('load', settings.loadSeconds, loadRun);
    const result = await loadRun;
    const mib = (bytes: number | null) => (bytes === null ? null : bytes / MIB);
    const metrics = [];
    for (const role of [...profile.roles(), 'total']) {
      const label = role === 'total' ? 'All server processes' : role;
      metrics.push(
        Metrics.value(`${role}.idle`, `${label}: idle RSS`, 'MiB', mib(profile.idle(role))),
        Metrics.value(`${role}.steady`, `${label}: steady RSS under load`, 'MiB', mib(profile.steady(role))),
        Metrics.value(`${role}.peak`, `${label}: peak RSS`, 'MiB', mib(profile.peak(role))),
        Metrics.value(`${role}.cpu`, `${label}: CPU used under load`, 'cores', profile.cpuCores(role)),
      );
    }
    metrics.push(Metrics.value('load.rps', 'Throughput during the memory run', 'req/s', result.throughput));
    return StackOutcomes.ok(metrics, stack.annotations(this.id), { samples: profile.sampleCount, load: result });
  }
}

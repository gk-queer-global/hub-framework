import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { TemplateString } from '../config/template.ts';
import { Metrics } from '../domain/metric-factory.ts';
import { type Metric, type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { ServerSpec, StackUnderTest } from '../domain/stack.ts';
import { CommandSteps } from './command-steps.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';

/** Wall time from an empty directory (fresh git clone, empty package caches) to a served health check. */
export class SetupTimeMeasurement implements Measurement {
  readonly id = 'setup-time';
  readonly title = 'Setup time (fresh clone to first 200 on /health)';
  readonly phase = 'isolated' as const;
  readonly method = 'Each run uses a new empty directory and empty Go and npm caches inside it (GOMODCACHE, GOCACHE, npm_config_cache), so every dependency is downloaded through this machine\'s network proxy. The steps (git clone of the pushed branch, install, build, migrate) run in order; a part with a server ends at its first 200 on the health path. Browser downloads for test tools are skipped (PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1) on both stacks.';
  readonly sources = [{ title: 'The Twelve-Factor App, V. Build, release, run', url: 'https://12factor.net/build-release-run' }];
  readonly notes = ['Network time is included and depends on this container\'s proxy; treat absolute values as indicative and the A/B ratio as the finding.'];

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    if (stack.setup.length === 0) return StackOutcomes.skipped('stack declares no setup steps');
    const steps = new CommandSteps(context.commands);
    const perPart = new Map<string, number[]>();
    const totals: number[] = [];
    for (let run = 0; run < context.settings.setupRuns; run += 1) {
      const dir = await mkdtemp(join(context.workDir, `setup-${stack.id}-`));
      const variables = { SETUP_DIR: dir, WORK_DIR: context.workDir };
      const env = Object.fromEntries(Object.entries(context.settings.setupEnvironment).map(([k, v]) => [k, TemplateString.resolve(v, variables)]));
      let total = 0;
      try {
        for (const part of stack.setup) {
          context.log(`  ${stack.id} setup run ${run + 1}: ${part.label}`);
          const started = performance.now();
          await steps.runAll(part.steps, variables, env);
          if (part.start) {
            const r = (text: string) => TemplateString.resolve(text, variables);
            const spec: ServerSpec = { ...part.start, cwd: r(part.start.cwd), run: r(part.start.run), env: Object.fromEntries(Object.entries(part.start.env).map(([k, v]) => [k, r(v)])) };
            const server = await context.supervisor.start(spec, { env });
            await server.stop();
          }
          const elapsed = performance.now() - started;
          total += elapsed;
          perPart.set(part.label, [...(perPart.get(part.label) ?? []), elapsed / 1000]);
        }
        totals.push(total / 1000);
      } finally {
        await chmod(dir, 0o755).catch(() => {});
        await context.commands.run({ name: 'clean setup dir', cwd: context.workDir, run: `chmod -R u+w '${dir}' && rm -rf '${dir}'`, env: {}, timeoutMs: 300_000 });
        await rm(dir, { recursive: true, force: true });
      }
    }
    const metrics: Metric[] = [...perPart.entries()].map(([label, values]) => Metrics.sampled(`part.${label}`, label, 's', values));
    metrics.push(Metrics.sampled('total', 'Total (sum of parts, run one after another)', 's', totals));
    metrics.push(Metrics.value('runs', 'Runs', 'runs', totals.length));
    return StackOutcomes.ok(metrics, stack.annotations(this.id));
  }
}

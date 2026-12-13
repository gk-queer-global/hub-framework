import { mkdir } from 'node:fs/promises';
import type { EnvironmentInfo, EvaluationResult, MeasurementReport, StackOutcome } from '../domain/results.ts';
import { StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import { FixtureLoader } from '../fixture/fixture-loader.ts';
import { FixtureSpec } from '../fixture/fixture.ts';
import { CommandSteps } from '../measurements/command-steps.ts';
import { type Measurement, type MeasurementContext, PHASE_ORDER } from '../measurements/measurement.ts';
import type { MeasurementRegistry } from '../measurements/measurement-registry.ts';
import type { CommandRunner } from '../ports/command-runner.ts';
import type { LoadGenerator, LoadModel } from '../ports/load-generator.ts';
import type { ProcessSampler } from '../ports/process-sampler.ts';
import type { ProcessSupervisor } from '../ports/process-supervisor.ts';
import type { EvaluationSettings } from './settings.ts';

export interface EvaluationDependencies {
  readonly commands: CommandRunner;
  readonly supervisor: ProcessSupervisor;
  readonly sampler: ProcessSampler;
  readonly loadGenerators: Readonly<Record<LoadModel, LoadGenerator>>;
  readonly fixtureLoader?: FixtureLoader;
  readonly log?: (message: string) => void;
  /** Called after every measurement with the result so far (for crash-safe partial writes). */
  readonly onProgress?: (partial: EvaluationResult) => Promise<void>;
}

/**
 * Runs every selected measurement on every stack: build each stack, then the
 * phases in order (static, cold, live, isolated). In the live phase each
 * stack is reset, started once, loaded with the fixture, measured and
 * stopped before the next stack starts, so stacks never share the machine.
 */
export class EvaluationRun {
  readonly #stacks: readonly StackUnderTest[];
  readonly #registry: MeasurementRegistry;
  readonly #settings: EvaluationSettings;
  readonly #deps: EvaluationDependencies;
  readonly #log: (message: string) => void;
  readonly #outcomes = new Map<string, Map<string, StackOutcome>>();
  readonly #durations = new Map<string, number>();
  #startedAt = new Date().toISOString();
  #environment: EnvironmentInfo = { cpuModel: 'unknown', cpuCount: 0, memoryGiB: 0, os: 'unknown', versions: {} };
  #caveats: readonly string[] = [];

  constructor(stacks: readonly StackUnderTest[], registry: MeasurementRegistry, settings: EvaluationSettings, deps: EvaluationDependencies) {
    if (stacks.length === 0) throw new Error('at least one stack is needed');
    if (new Set(stacks.map((s) => s.id)).size !== stacks.length) throw new Error('stack ids must be unique');
    this.#stacks = stacks;
    this.#registry = registry;
    this.#settings = settings;
    this.#deps = deps;
    this.#log = deps.log ?? (() => {});
  }

  async run(options: { workDir: string; environment: EnvironmentInfo; caveats?: readonly string[]; skipBuild?: boolean }): Promise<EvaluationResult> {
    this.#startedAt = new Date().toISOString();
    this.#environment = options.environment;
    this.#caveats = options.caveats ?? [];
    await mkdir(options.workDir, { recursive: true });
    const buildFailures = new Map<string, unknown>();
    if (!options.skipBuild) {
      for (const stack of this.#stacks) {
        this.#log(`build ${stack.id}`);
        try {
          await new CommandSteps(this.#deps.commands).runAll(stack.build);
        } catch (error) {
          buildFailures.set(stack.id, error);
        }
      }
    }
    const context = (live?: MeasurementContext['live']): MeasurementContext => ({
      settings: this.#settings,
      commands: this.#deps.commands,
      supervisor: this.#deps.supervisor,
      sampler: this.#deps.sampler,
      loadGenerators: this.#deps.loadGenerators,
      workDir: options.workDir,
      log: this.#log,
      ...(live ? { live } : {}),
    });
    for (const phase of PHASE_ORDER) {
      const measurements = this.#registry.inPhase(phase);
      if (measurements.length === 0) continue;
      if (phase === 'live') {
        for (const stack of this.#stacks) await this.#livePhase(stack, measurements, buildFailures.get(stack.id), context);
      } else {
        for (const measurement of measurements) {
          for (const stack of this.#stacks) {
            const failure = buildFailures.get(stack.id);
            await this.#measure(measurement, stack, () => (failure ? Promise.resolve(StackOutcomes.failed(`build failed: ${(failure as Error).message}`)) : measurement.measure(stack, context())));
          }
        }
      }
    }
    return this.#result();
  }

  async #livePhase(stack: StackUnderTest, measurements: readonly Measurement[], buildFailure: unknown, context: (live?: MeasurementContext['live']) => MeasurementContext): Promise<void> {
    if (buildFailure) {
      for (const m of measurements) this.#record(m.id, stack.id, StackOutcomes.failed(`build failed: ${(buildFailure as Error).message}`), 0);
      return;
    }
    this.#log(`live ${stack.id}: reset, start, load fixture`);
    let server;
    try {
      await new CommandSteps(this.#deps.commands).runAll(stack.reset);
      server = await this.#deps.supervisor.start(stack.server);
      const fixture = await (this.#deps.fixtureLoader ?? new FixtureLoader()).load(stack.baseUrl, stack.adminToken, new FixtureSpec(this.#settings.fixture));
      this.#log(`live ${stack.id}: fixture loaded in ${Math.round(fixture.loadMs)} ms (${fixture.approvedIds.length} approved, ${fixture.pendingIds.length} pending, ${fixture.searchMatches} search matches)`);
      for (const measurement of measurements) await this.#measure(measurement, stack, () => measurement.measure(stack, context({ server: server!, fixture })));
    } catch (error) {
      for (const m of measurements) if (!this.#outcomes.get(m.id)?.has(stack.id)) this.#record(m.id, stack.id, StackOutcomes.failed(error), 0);
    } finally {
      await server?.stop();
    }
  }

  async #measure(measurement: Measurement, stack: StackUnderTest, work: () => Promise<StackOutcome>): Promise<void> {
    this.#log(`${measurement.id} ${stack.id}`);
    const started = performance.now();
    let outcome: StackOutcome;
    try {
      outcome = await work();
    } catch (error) {
      outcome = StackOutcomes.failed(error);
    }
    if (outcome.status !== 'ok') this.#log(`  ${measurement.id} ${stack.id}: ${outcome.status}: ${outcome.reason}`);
    this.#record(measurement.id, stack.id, outcome, performance.now() - started);
    await this.#deps.onProgress?.(this.#result());
  }

  #record(measurementId: string, stackId: string, outcome: StackOutcome, durationMs: number): void {
    const byStack = this.#outcomes.get(measurementId) ?? new Map<string, StackOutcome>();
    byStack.set(stackId, outcome);
    this.#outcomes.set(measurementId, byStack);
    this.#durations.set(measurementId, (this.#durations.get(measurementId) ?? 0) + durationMs);
  }

  #result(): EvaluationResult {
    const measurements: MeasurementReport[] = [];
    for (const m of this.#registry.all()) {
      const byStack = this.#outcomes.get(m.id);
      if (!byStack) continue;
      measurements.push({
        id: m.id, title: m.title, method: m.method, sources: m.sources, notes: m.notes,
        stacks: Object.fromEntries(byStack), durationMs: Math.round(this.#durations.get(m.id) ?? 0),
      });
    }
    return {
      startedAt: this.#startedAt, finishedAt: new Date().toISOString(), profile: this.#settings.profile, settings: this.#settings,
      environment: this.#environment, caveats: this.#caveats, stacks: this.#stacks.map((s) => s.summary()), measurements,
    };
  }
}

import type { Source, StackOutcome } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { LoadedFixture } from '../fixture/fixture.ts';
import type { EvaluationSettings } from '../orchestration/settings.ts';
import type { CommandRunner } from '../ports/command-runner.ts';
import type { LoadGenerator, LoadModel } from '../ports/load-generator.ts';
import type { ProcessSampler } from '../ports/process-sampler.ts';
import type { ProcessSupervisor, RunningServer } from '../ports/process-supervisor.ts';

/**
 * When a measurement runs:
 * - static: after the build, no server running
 * - cold: starts and stops its own servers
 * - live: shares one running server per stack, loaded with the fixture
 * - isolated: runs heavy processes of its own (test suites, fresh clones)
 */
export type Phase = 'static' | 'cold' | 'live' | 'isolated';

export const PHASE_ORDER: readonly Phase[] = ['static', 'cold', 'live', 'isolated'];

export interface LiveStack {
  readonly server: RunningServer;
  readonly fixture: LoadedFixture;
}

export interface MeasurementContext {
  readonly settings: EvaluationSettings;
  readonly commands: CommandRunner;
  readonly supervisor: ProcessSupervisor;
  readonly sampler: ProcessSampler;
  readonly loadGenerators: Readonly<Record<LoadModel, LoadGenerator>>;
  /** Scratch directory for this evaluation run. */
  readonly workDir: string;
  readonly log: (message: string) => void;
  /** Set during the live phase only. */
  readonly live?: LiveStack;
}

/** One kind of measurement, applied to every stack the same way. */
export interface Measurement {
  readonly id: string;
  readonly title: string;
  readonly phase: Phase;
  /** How it is measured, in a sentence or two (shown in the report). */
  readonly method: string;
  readonly sources: readonly Source[];
  /** Notes that hold for every stack. */
  readonly notes: readonly string[];
  /** Metric keys repeated in the report's headline table (optional). */
  readonly headline?: readonly string[];
  measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome>;
}

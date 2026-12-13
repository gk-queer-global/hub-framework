import { CommandOutcome, CommandSequenceOutcome } from '../domain/command-outcome.ts';
import { StackId } from '../domain/identifiers.ts';
import type { PreparedWorkspace, RunningServer, StackAdapter, StartOptions } from '../stacks/stack-adapter.ts';
import type { ReferenceBehaviour } from './reference-behaviour.ts';
import { ReferenceServer } from './reference-server.ts';

const nothingToDo = (label: string): CommandSequenceOutcome =>
  new CommandSequenceOutcome([new CommandOutcome({ label, command: '(reference implementation: nothing to run)', exitCode: 0, durationMs: 0 })]);

/**
 * A {@link StackAdapter} over the in-memory reference server with a set of
 * behaviours plugged in. It lets the real {@link Grader} grade a reference
 * solution (or a modelled baseline) without any stack's toolchain.
 */
export class ReferenceStack implements StackAdapter {
  readonly id: StackId;
  readonly name: string;
  readonly #behaviours: readonly ReferenceBehaviour[];

  constructor(label: string, behaviours: readonly ReferenceBehaviour[]) {
    this.id = StackId.of(label);
    this.name = `reference (${behaviours.map((behaviour) => behaviour.name).join(', ') || 'contract only'})`;
    this.#behaviours = Object.freeze([...behaviours]);
  }

  describeSource(): string {
    return this.name;
  }

  workspaceGuide(): string {
    return 'The reference implementation has no workspace.';
  }

  async prepareWorkspace(): Promise<PreparedWorkspace> {
    throw new Error('the reference implementation has no workspace to prepare');
  }

  async build(): Promise<CommandSequenceOutcome> {
    return nothingToDo('build');
  }

  async start(_dir: string, _scratchDir: string, options: StartOptions): Promise<RunningServer> {
    const server = new ReferenceServer(options.adminToken, this.#behaviours);
    const baseUrl = await server.start(options.port);
    return { baseUrl, output: '', stop: () => server.stop() };
  }

  async runOwnTests(): Promise<CommandSequenceOutcome> {
    return nothingToDo('own tests');
  }
}

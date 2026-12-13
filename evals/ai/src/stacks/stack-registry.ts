import type { StackId } from '../domain/identifiers.ts';
import type { ProcessRunner } from '../process/process-runner.ts';
import type { StackAdapter } from './stack-adapter.ts';
import type { HarnessConfig, StackConfig } from './stack-config.ts';

/** What an adapter factory gets to build its adapter. */
export interface AdapterContext {
  readonly config: StackConfig;
  readonly harness: HarnessConfig;
  readonly runner: ProcessRunner;
}

export type AdapterFactory = (context: AdapterContext) => StackAdapter;

/** Raised when a stack or adapter type is unknown. */
export class UnknownStackError extends Error {
  constructor(what: string, id: string, known: readonly string[]) {
    super(`unknown ${what} "${id}"; known: ${known.join(', ')}`);
    this.name = 'UnknownStackError';
  }
}

/** Adapter types by name, so stacks.yaml picks an implementation without an if-chain. */
export class AdapterTypeRegistry {
  readonly #factories = new Map<string, AdapterFactory>();

  register(type: string, factory: AdapterFactory): this {
    this.#factories.set(type, factory);
    return this;
  }

  create(context: AdapterContext): StackAdapter {
    const factory = this.#factories.get(context.config.adapter);
    if (!factory) throw new UnknownStackError('adapter type', context.config.adapter, [...this.#factories.keys()]);
    return factory(context);
  }
}

/** The configured stacks, keyed by id. */
export class StackRegistry {
  readonly #stacks = new Map<string, StackAdapter>();

  constructor(adapters: readonly StackAdapter[]) {
    for (const adapter of adapters) this.#stacks.set(adapter.id.value, adapter);
  }

  static fromConfig(harness: HarnessConfig, types: AdapterTypeRegistry, runner: ProcessRunner): StackRegistry {
    return new StackRegistry(harness.stacks.map((config) => types.create({ config, harness, runner })));
  }

  get(id: StackId | string): StackAdapter {
    const key = typeof id === 'string' ? id.trim().toLowerCase() : id.value;
    const adapter = this.#stacks.get(key);
    if (!adapter) throw new UnknownStackError('stack', key, this.ids);
    return adapter;
  }

  get ids(): string[] {
    return [...this.#stacks.keys()].sort();
  }

  all(): StackAdapter[] {
    return this.ids.map((id) => this.#stacks.get(id)!);
  }
}

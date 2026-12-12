import { ConfigurationError, InvalidTransitionError } from '../core/errors.js';

/** A named move from one or more states to a target state, such as `approve`. */
export class Transition {
  readonly from: ReadonlySet<string>;

  constructor(
    readonly name: string,
    from: Iterable<string>,
    readonly to: string,
  ) {
    this.from = new Set(from);
  }

  /** Whether a record in `state` may take this transition. */
  allowsFrom(state: string): boolean {
    return this.from.has(state);
  }
}

/** The plain shape of a lifecycle, as written in an aggregate descriptor. */
export interface LifecycleSpec {
  readonly initial: string;
  readonly states: readonly string[];
  readonly public: readonly string[];
  readonly transitions: readonly { readonly name: string; readonly from: readonly string[]; readonly to: string }[];
}

/**
 * The state machine of an aggregate: which states exist, which one new
 * records start in, which are visible to anyone, and which named transitions
 * move records between them.
 */
export class Lifecycle {
  readonly states: ReadonlySet<string>;
  readonly publicStates: ReadonlySet<string>;
  readonly #transitions: ReadonlyMap<string, Transition>;

  private constructor(
    readonly initial: string,
    states: readonly string[],
    publicStates: readonly string[],
    transitions: readonly Transition[],
  ) {
    this.states = new Set(states);
    this.publicStates = new Set(publicStates);
    this.#transitions = new Map(transitions.map((transition) => [transition.name, transition]));
  }

  /** Builds a lifecycle and checks that every state it mentions exists. */
  static fromSpec(spec: LifecycleSpec): Lifecycle {
    const states = new Set(spec.states);
    const problems: string[] = [];
    if (!states.has(spec.initial)) problems.push(`initial state "${spec.initial}" is not in states`);
    for (const state of spec.public) if (!states.has(state)) problems.push(`public state "${state}" is not in states`);
    if (spec.public.length === 0) problems.push('at least one state must be public');
    const names = new Set<string>();
    for (const transition of spec.transitions) {
      if (names.has(transition.name)) problems.push(`transition "${transition.name}" is defined twice`);
      names.add(transition.name);
      if (!states.has(transition.to)) problems.push(`transition "${transition.name}" targets unknown state "${transition.to}"`);
      for (const from of transition.from) {
        if (!states.has(from)) problems.push(`transition "${transition.name}" starts from unknown state "${from}"`);
      }
    }
    if (problems.length > 0) throw new ConfigurationError('invalid lifecycle', problems);
    return new Lifecycle(
      spec.initial,
      spec.states,
      spec.public,
      spec.transitions.map((transition) => new Transition(transition.name, transition.from, transition.to)),
    );
  }

  /** The state listed when a query names none: the first public state. */
  get defaultListState(): string {
    const [first] = this.publicStates;
    return first as string;
  }

  /** Names of every transition, in declaration order. */
  get actions(): readonly string[] {
    return [...this.#transitions.keys()];
  }

  hasState(state: string): boolean {
    return this.states.has(state);
  }

  isPublic(state: string): boolean {
    return this.publicStates.has(state);
  }

  /** The transition with this name, or `undefined`. */
  transition(action: string): Transition | undefined {
    return this.#transitions.get(action);
  }

  /** Actions a record in `state` may take now. */
  actionsFrom(state: string): readonly string[] {
    return [...this.#transitions.values()].filter((transition) => transition.allowsFrom(state)).map((transition) => transition.name);
  }

  /**
   * The state a record in `fromState` reaches through `action`.
   * @throws InvalidTransitionError when the action does not start from that state.
   */
  next(fromState: string, action: string): string {
    const transition = this.#transitions.get(action);
    if (!transition || !transition.allowsFrom(fromState)) throw new InvalidTransitionError(action, fromState);
    return transition.to;
  }
}

import { describe, expect, it } from 'vitest';
import { ConfigurationError, InvalidTransitionError, Lifecycle } from '../../src/index.js';
import { RESOURCE_DESCRIPTOR } from '../support/fixtures.js';

const lifecycle = Lifecycle.fromSpec(RESOURCE_DESCRIPTOR.lifecycle);

describe('Lifecycle', () => {
  it('knows its states, initial state and public states', () => {
    expect(lifecycle.initial).toBe('pending');
    expect([...lifecycle.states]).toEqual(['pending', 'approved', 'rejected']);
    expect(lifecycle.isPublic('approved')).toBe(true);
    expect(lifecycle.isPublic('pending')).toBe(false);
    expect(lifecycle.defaultListState).toBe('approved');
    expect(lifecycle.actions).toEqual(['approve', 'reject']);
  });

  it('moves records along declared transitions only', () => {
    expect(lifecycle.next('pending', 'approve')).toBe('approved');
    expect(lifecycle.next('pending', 'reject')).toBe('rejected');
    expect(() => lifecycle.next('approved', 'reject')).toThrow(InvalidTransitionError);
    expect(() => lifecycle.next('pending', 'publish')).toThrow(InvalidTransitionError);
  });

  it('lists the actions available from a state', () => {
    expect(lifecycle.actionsFrom('pending')).toEqual(['approve', 'reject']);
    expect(lifecycle.actionsFrom('approved')).toEqual([]);
  });

  it('refuses specs that mention unknown states, with every problem listed', () => {
    let error: unknown;
    try {
      Lifecycle.fromSpec({ initial: 'draft', states: ['open'], public: ['closed'], transitions: [{ name: 'close', from: ['gone'], to: 'closed' }] });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigurationError);
    expect((error as ConfigurationError).problems).toHaveLength(4);
  });

  it('refuses duplicate transition names and a spec without public states', () => {
    expect(() =>
      Lifecycle.fromSpec({
        initial: 'a',
        states: ['a', 'b'],
        public: [],
        transitions: [
          { name: 'go', from: ['a'], to: 'b' },
          { name: 'go', from: ['b'], to: 'a' },
        ],
      }),
    ).toThrow(/defined twice[\s\S]*at least one state must be public|at least one state must be public[\s\S]*defined twice/u);
  });
});

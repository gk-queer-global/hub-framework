import { SeededRandom } from './seeded-random.ts';

export const RESOURCE_KINDS = ['medical', 'financial', 'business', 'event', 'legal', 'housing', 'community'] as const;

export interface Submission {
  readonly title: string;
  readonly kind: (typeof RESOURCE_KINDS)[number];
  readonly location: string;
  readonly link: string;
  readonly description: string;
}

export interface FixtureSpecInit {
  readonly approved: number;
  readonly pending: number;
  readonly seed: number;
  /** One in every `searchEvery` approved records contains both search words. */
  readonly searchEvery: number;
}

const ADJECTIVES = ['Riverside', 'Northside', 'Harbor', 'Maple', 'Union', 'Lakeview', 'Downtown', 'Hillcrest', 'Eastgate', 'Westfield'];
const NOUNS = ['center', 'collective', 'network', 'project', 'alliance', 'house', 'circle', 'office', 'hub', 'group'];
const CITIES = ['Albany, NY', 'Troy, NY', 'Schenectady, NY', 'Saratoga Springs, NY', 'Hudson, NY', 'Kingston, NY'];
const FILLER = ['support', 'services', 'weekly', 'meetings', 'volunteers', 'welcome', 'appointments', 'drop-in', 'resources', 'advice', 'referrals', 'evening', 'peer', 'youth', 'seniors', 'families'];

/** The data set loaded into every stack before live measurements: same seed, same records. */
export class FixtureSpec {
  readonly approved: number;
  readonly pending: number;
  readonly seed: number;
  readonly searchEvery: number;
  /** Two words that appear together only in the records marked for search. */
  readonly searchQuery = 'sliding scale';

  constructor(init: FixtureSpecInit) {
    for (const [name, value] of Object.entries({ approved: init.approved, pending: init.pending, seed: init.seed, searchEvery: init.searchEvery })) {
      if (!Number.isInteger(value) || value < 0) throw new RangeError(`fixture ${name} must be a whole number, 0 or more`);
    }
    if (init.searchEvery < 1) throw new RangeError('fixture searchEvery must be 1 or more');
    this.approved = init.approved;
    this.pending = init.pending;
    this.seed = init.seed;
    this.searchEvery = init.searchEvery;
  }

  /** How many approved records match `searchQuery`. */
  get expectedSearchMatches(): number {
    return Math.ceil(this.approved / this.searchEvery);
  }

  /** Approved submissions first, then pending ones; deterministic for a seed. */
  submissions(): { approved: Submission[]; pending: Submission[] } {
    const random = new SeededRandom(this.seed);
    const make = (n: number, searchable: boolean): Submission => {
      const words = Array.from({ length: 12 }, () => random.pick(FILLER));
      if (searchable) words.splice(4, 0, 'sliding', 'scale');
      return {
        title: `${random.pick(ADJECTIVES)} ${random.pick(NOUNS)} ${n}`,
        kind: random.pick(RESOURCE_KINDS),
        location: random.pick(CITIES),
        link: `https://example.org/resource/${n}`,
        description: `Fixture record ${n}: ${words.join(' ')}.`,
      };
    };
    const approved = Array.from({ length: this.approved }, (_, i) => make(i + 1, i % this.searchEvery === 0));
    const pending = Array.from({ length: this.pending }, (_, i) => make(this.approved + i + 1, false));
    return { approved, pending };
  }

  toJSON(): FixtureSpecInit & { searchQuery: string } {
    return { approved: this.approved, pending: this.pending, seed: this.seed, searchEvery: this.searchEvery, searchQuery: this.searchQuery };
  }
}

/** What the loader created on one stack. */
export interface LoadedFixture {
  readonly approvedIds: readonly string[];
  readonly pendingIds: readonly string[];
  readonly searchQuery: string;
  readonly searchMatches: number;
  readonly loadMs: number;
}

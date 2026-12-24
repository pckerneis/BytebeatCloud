import { describe, it, expect } from 'vitest';
import { ModeOption } from '../../src/model/expression';
import {
  EMPTY_SEARCH_FILTERS,
  countActiveFilters,
  getSort,
  hasSearchCriteria,
  parseForkOf,
  parseSearchQuery,
  toSearchParams,
  toSearchQuery,
} from '../../src/model/searchFilters';

const POST_ID = '3f2b8c1e-0000-4000-8000-1234567890ab';

describe('parseForkOf', () => {
  it('accepts a username, a post id or a post link', () => {
    expect(parseForkOf(' @nir ')).toBe('@nir');
    expect(parseForkOf(POST_ID.toUpperCase())).toBe(POST_ID);
    expect(parseForkOf(`https://bytebeat.cloud/post/${POST_ID}#comments`)).toBe(POST_ID);
  });

  it('rejects anything else', () => {
    expect(parseForkOf('')).toBeNull();
    expect(parseForkOf('Night bus')).toBeNull();
    expect(parseForkOf('@a b')).toBeNull();
    expect(parseForkOf(`/playlists/${POST_ID}`)).toBeNull();
  });
});

describe('parseSearchQuery', () => {
  it('is the opposite of toSearchQuery', () => {
    const filters = {
      terms: 'night bus',
      by: ['nir', 'two2fall'],
      forkOf: POST_ID,
      period: 'custom' as const,
      from: '2026-01-01',
      to: '2026-02-01',
      type: 'fork' as const,
      categories: ['track' as const, 'none' as const],
      modes: [ModeOption.Float, ModeOption.C],
      sort: 'favorites' as const,
    };
    expect(parseSearchQuery(toSearchQuery(filters))).toEqual(filters);
    expect(toSearchQuery(EMPTY_SEARCH_FILTERS)).toEqual({});
  });

  it('ignores invalid values', () => {
    expect(
      parseSearchQuery({
        terms: ['a', 'b'],
        fork_of: 'Night bus',
        period: 'decade',
        from: '2026-13-45',
        type: 'x',
        category: 'x',
        mode: 'x',
        sort: 'x',
      }),
    ).toEqual(EMPTY_SEARCH_FILTERS);
  });

  it('accepts several authors, with or without @, once each', () => {
    expect(parseSearchQuery({ by: '@nir' }).by).toEqual(['nir']);
    expect(parseSearchQuery({ by: 'nir, @bob,,NIR' }).by).toEqual(['nir', 'bob']);
  });
});

describe('active filters', () => {
  it('does not count the terms, the sort, or a custom period without dates', () => {
    const filters = {
      ...EMPTY_SEARCH_FILTERS,
      period: 'custom' as const,
      sort: 'favorites' as const,
    };
    expect(countActiveFilters({ ...filters, terms: 'bus' })).toBe(0);
    expect(hasSearchCriteria(filters)).toBe(false);
    expect(hasSearchCriteria({ ...filters, terms: 'bus' })).toBe(true);
    expect(countActiveFilters({ ...filters, by: ['nir', 'bob'] })).toBe(2);
    expect(countActiveFilters({ ...filters, categories: ['track', 'none'] })).toBe(2);
    expect(countActiveFilters({ ...filters, modes: [ModeOption.C] })).toBe(1);
    expect(hasSearchCriteria({ ...filters, from: '2026-01-01' })).toBe(true);
  });

  it('sorts by relevance only when there are terms', () => {
    expect(getSort({ ...EMPTY_SEARCH_FILTERS, terms: 'bus' })).toBe('relevance');
    expect(getSort(EMPTY_SEARCH_FILTERS)).toBe('newest');
    expect(getSort({ ...EMPTY_SEARCH_FILTERS, sort: 'relevance' })).toBe('newest');
  });
});

describe('toSearchParams', () => {
  it('sends every author', () => {
    const params = toSearchParams({ ...EMPTY_SEARCH_FILTERS, by: ['nir', 'bob'] });
    expect(params.by_authors).toEqual(['nir', 'bob']);
  });

  it('sends every category', () => {
    const params = toSearchParams({ ...EMPTY_SEARCH_FILTERS, categories: ['cover', 'none'] });
    expect(params.by_categories).toEqual(['cover', 'none']);
  });

  it('sends every mode', () => {
    const modes = [ModeOption.Float, ModeOption.C];
    expect(toSearchParams({ ...EMPTY_SEARCH_FILTERS, modes }).by_modes).toEqual(['float', 'c']);
  });

  it('only sends the query for a search by text', () => {
    expect(toSearchParams({ ...EMPTY_SEARCH_FILTERS, terms: 'bus' })).toEqual({ query: 'bus' });
  });

  it('distinguishes the forks of an author from the forks of a post', () => {
    expect(toSearchParams({ ...EMPTY_SEARCH_FILTERS, forkOf: '@nir' })).toMatchObject({
      fork_of_author: 'nir',
    });
    expect(toSearchParams({ ...EMPTY_SEARCH_FILTERS, forkOf: POST_ID })).toMatchObject({
      fork_of_post: POST_ID,
    });
  });

  it('converts periods', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    expect(toSearchParams({ ...EMPTY_SEARCH_FILTERS, period: 'week' }, now)).toMatchObject({
      published_from: '2026-12-14T12:00:00.000Z',
    });
  });

  it('includes the whole last day of custom dates', () => {
    const params = toSearchParams({
      ...EMPTY_SEARCH_FILTERS,
      period: 'custom',
      from: '2026-01-31',
      to: '2026-01-31',
    });
    expect(params.published_from).toBe(new Date(2026, 0, 31).toISOString());
    expect(params.published_before).toBe(new Date(2026, 1, 1).toISOString());
  });
});

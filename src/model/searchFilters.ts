import type { ParsedUrlQuery } from 'querystring';
import { MODE_FILTERS, type ModeOption } from './expression';
import { parseOptions } from './filterOptions';
import { parseCategories, type CategoryFilterValue } from './postCategory';

export const SEARCH_PERIODS = { week: 7, month: 30, year: 365 } as const;
export type SearchPeriod = keyof typeof SEARCH_PERIODS | 'custom' | '';
export type SearchType = 'fork' | 'original' | '';
export type SearchSort = 'relevance' | 'newest' | 'favorites';

/** Filters of the search page. An empty string means that the filter is not set. */
export interface SearchFilters {
  terms: string;
  /** Usernames, without @. Posts by any of them match. */
  by: string[];
  /** "@username" or the id of a post */
  forkOf: string;
  period: SearchPeriod;
  /** Local dates (YYYY-MM-DD, inclusive), for the custom period */
  from: string;
  to: string;
  type: SearchType;
  /** Posts of any of them match */
  categories: CategoryFilterValue[];
  /** Posts in any of them match */
  modes: ModeOption[];
  /** Empty for the default sort, see getSort */
  sort: SearchSort | '';
}

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  terms: '',
  by: [],
  forkOf: '',
  period: '',
  from: '',
  to: '',
  type: '',
  categories: [],
  modes: [],
  sort: '',
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const POST_ID_REGEX = new RegExp(`^${UUID}$`, 'i');
const POST_LINK_REGEX = new RegExp(`/post/(${UUID})(?=$|[/?#])`, 'i');
const USERNAME_REGEX = /^[A-Za-z0-9_.-]{3,32}$/;

function oneOf<T extends string>(value: string, allowed: readonly T[]): T | '' {
  return allowed.includes(value as T) ? (value as T) : '';
}

function parseDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : '';
}

/**
 * Read what the user typed in the "Fork of" field. Returns null when it is neither
 * an @username, nor the id or the link of a post.
 */
export function parseForkOf(value: string): string | null {
  const text = value.trim();
  if (text.startsWith('@')) return USERNAME_REGEX.test(text.slice(1)) ? text : null;
  if (POST_ID_REGEX.test(text)) return text.toLowerCase();
  return POST_LINK_REGEX.exec(text)?.[1].toLowerCase() ?? null;
}

/** Add the usernames found in a text, separated by commas or spaces, with or without @ */
export function addUsernames(usernames: string[], text: string): string[] {
  const result = [...usernames];
  for (const name of text.split(/[\s,]+/)) {
    const username = name.replace(/^@/, '');
    const isKnown = result.some((other) => other.toLowerCase() === username.toLowerCase());
    if (username && !isKnown) result.push(username);
  }
  return result;
}

export function parseSearchQuery(query: ParsedUrlQuery): SearchFilters {
  const get = (key: string) => {
    const value = query[key];
    return typeof value === 'string' ? value.trim() : '';
  };

  const from = parseDate(get('from'));
  const to = parseDate(get('to'));

  return {
    terms: get('terms'),
    by: addUsernames([], get('by')),
    forkOf: parseForkOf(get('fork_of')) ?? '',
    period:
      from || to ? 'custom' : oneOf(get('period'), ['week', 'month', 'year', 'custom'] as const),
    from,
    to,
    type: oneOf(get('type'), ['fork', 'original'] as const),
    categories: parseCategories(query.category),
    modes: parseOptions(MODE_FILTERS, query.mode),
    sort: oneOf(get('sort'), ['relevance', 'newest', 'favorites'] as const),
  };
}

/** The opposite of parseSearchQuery. Filters that are not set are left out. */
export function toSearchQuery(filters: SearchFilters): Record<string, string> {
  const isCustom = filters.period === 'custom';
  const query = {
    terms: filters.terms,
    by: filters.by.join(','),
    fork_of: filters.forkOf,
    period: filters.period,
    from: isCustom ? filters.from : '',
    to: isCustom ? filters.to : '',
    type: filters.type,
    category: filters.categories.join(','),
    mode: filters.modes.join(','),
    sort: filters.sort,
  };
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== ''));
}

/** Whether there is anything to search for: sorting alone is not a search. */
export function hasSearchCriteria(filters: SearchFilters): boolean {
  return Boolean(filters.terms) || countActiveFilters(filters) > 0;
}

export function countActiveFilters(filters: SearchFilters): number {
  const hasPeriod = filters.period === 'custom' ? filters.from || filters.to : filters.period;
  const single = [filters.forkOf, hasPeriod, filters.type].filter(Boolean);
  return filters.by.length + filters.categories.length + filters.modes.length + single.length;
}

export function getSort(filters: SearchFilters): SearchSort {
  if (!filters.terms) return filters.sort === 'favorites' ? 'favorites' : 'newest';
  return filters.sort || 'relevance';
}

/** Start of a local day, as an ISO timestamp */
function startOfDay(date: string, addDays = 0): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day + addDays).toISOString();
}

/**
 * Parameters of the search_posts function, without the pagination. Filters that are not set
 * are left out, so that a search by text works with any version of the function.
 */
export function toSearchParams(
  filters: SearchFilters,
  now: Date = new Date(),
): Record<string, string | string[] | boolean> {
  const params: Record<string, string | string[] | boolean> = { query: filters.terms };
  const { by, forkOf, period, from, to, type, categories, modes } = filters;

  if (by.length > 0) params.by_authors = by;
  if (forkOf.startsWith('@')) params.fork_of_author = forkOf.slice(1);
  else if (forkOf) params.fork_of_post = forkOf;

  if (period === 'custom') {
    if (from) params.published_from = startOfDay(from);
    if (to) params.published_before = startOfDay(to, 1);
  } else if (period) {
    const days = SEARCH_PERIODS[period];
    params.published_from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  }

  if (type) params.only_forks = type === 'fork';
  if (categories.length > 0) params.by_categories = categories;
  if (modes.length > 0) params.by_modes = modes;

  const sort = getSort(filters);
  if (sort !== 'relevance') params.sort_by = sort;

  return params;
}

/**
 * Props of a link to the search page. The hidden "back" parameter makes the search page
 * show a back button: it is not in the address, so it is lost when the link is shared.
 */
export function searchLink(filters: Partial<SearchFilters>) {
  const query = toSearchQuery({ ...EMPTY_SEARCH_FILTERS, ...filters });
  return {
    href: { pathname: '/search', query: { ...query, back: '1' } },
    as: { pathname: '/search', query },
  };
}

export type PostCategory = 'track' | 'cover' | 'experiment' | 'casual';

/** Same values as the posts_category_check constraint of the posts table */
export const POST_CATEGORIES: { value: PostCategory; label: string; description: string }[] = [
  { value: 'track', label: 'Track', description: 'A piece you consider finished' },
  { value: 'cover', label: 'Cover / remix', description: 'Based on an existing piece' },
  {
    value: 'experiment',
    label: 'Experiment',
    description: 'A sketch, a formula, a technical test',
  },
  { value: 'casual', label: 'Casual', description: 'A joke, a trend or a passing thought' },
];

/** What the feeds can be filtered by. "none" stands for the posts without a category. */
export type CategoryFilterValue = PostCategory | 'none';

export const CATEGORY_FILTERS: { value: CategoryFilterValue; label: string }[] = [
  ...POST_CATEGORIES,
  { value: 'none', label: 'No category' },
];

export function toPostCategory(value: unknown): PostCategory | null {
  return POST_CATEGORIES.find((category) => category.value === value)?.value ?? null;
}

export function getCategoryLabel(value: PostCategory): string {
  return POST_CATEGORIES.find((category) => category.value === value)?.label ?? value;
}

/** Read the categories of an address, separated by commas. Unknown ones are ignored. */
export function parseCategories(value: string | string[] | undefined): CategoryFilterValue[] {
  const names = typeof value === 'string' ? value.split(',') : [];
  return CATEGORY_FILTERS.map((filter) => filter.value).filter((name) => names.includes(name));
}

/** Add or remove a filter. Picking all of them is the same as no filter. */
export function toggleCategory(
  selected: CategoryFilterValue[],
  category: CategoryFilterValue,
): CategoryFilterValue[] {
  const next = selected.includes(category)
    ? selected.filter((other) => other !== category)
    : [...selected, category];
  return next.length === CATEGORY_FILTERS.length ? [] : next;
}

/** PostgREST condition for the queries that do not go through a feed function */
export function toCategoryCondition(selected: CategoryFilterValue[]): string {
  const condition = `category.in.(${selected.filter((value) => value !== 'none').join(',')})`;
  return selected.includes('none') ? `${condition},category.is.null` : condition;
}

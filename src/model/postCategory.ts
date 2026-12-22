export type PostCategory = 'track' | 'cover' | 'experiment' | 'shitpost';

/** Same values as the posts_category_check constraint of the posts table */
export const POST_CATEGORIES: { value: PostCategory; label: string; description: string }[] = [
  { value: 'track', label: 'Track', description: 'A piece you consider finished' },
  { value: 'cover', label: 'Cover / remix', description: 'Based on an existing piece' },
  {
    value: 'experiment',
    label: 'Experiment',
    description: 'A sketch, a formula, a technical test',
  },
  { value: 'shitpost', label: 'Shitpost', description: 'A joke or a passing thought' },
];

export function toPostCategory(value: unknown): PostCategory | null {
  return POST_CATEGORIES.find((category) => category.value === value)?.value ?? null;
}

export function getCategoryLabel(value: PostCategory): string {
  return POST_CATEGORIES.find((category) => category.value === value)?.label ?? value;
}

/** Read the categories of an address, separated by commas. Unknown ones are ignored. */
export function parseCategories(value: string | string[] | undefined): PostCategory[] {
  const names = typeof value === 'string' ? value.split(',') : [];
  return POST_CATEGORIES.map((category) => category.value).filter((name) => names.includes(name));
}

/** Add or remove a category. Picking all of them is the same as no filter. */
export function toggleCategory(selected: PostCategory[], category: PostCategory): PostCategory[] {
  const next = selected.includes(category)
    ? selected.filter((other) => other !== category)
    : [...selected, category];
  return next.length === POST_CATEGORIES.length ? [] : next;
}

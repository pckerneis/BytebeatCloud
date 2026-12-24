export interface FilterOption<T extends string> {
  value: T;
  label: string;
}

/** Read the options of an address, separated by commas. Unknown ones are ignored. */
export function parseOptions<T extends string>(
  options: FilterOption<T>[],
  value: string | string[] | undefined,
): T[] {
  const names = typeof value === 'string' ? value.split(',') : [];
  return options.map((option) => option.value).filter((name) => names.includes(name));
}

/** Add or remove an option. Picking all of them is the same as no filter. */
export function toggleOption<T extends string>(
  options: FilterOption<T>[],
  selected: T[],
  value: T,
): T[] {
  const next = selected.includes(value)
    ? selected.filter((other) => other !== value)
    : [...selected, value];
  return next.length === options.length ? [] : next;
}

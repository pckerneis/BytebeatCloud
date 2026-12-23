/** LIKE wildcards typed by the user are matched literally */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

/**
 * Conditions for PostgREST's `or`, one per word: each word has to be in at least one of the columns.
 */
export function toWordConditions(text: string, columns: string[]): string[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      // PostgREST reads * as % and has no escape for it, so it matches any single character instead
      const pattern = `%${escapeLike(word).replace(/\*/g, '_')}%`;
      // In quotes, so that commas and parentheses are not read as syntax
      const quoted = `"${pattern.replace(/[\\"]/g, '\\$&')}"`;
      return columns.map((column) => `${column}.ilike.${quoted}`).join(',');
    });
}

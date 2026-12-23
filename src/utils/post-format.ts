/**
 * Default fallback for untitled posts
 */
export const UNTITLED_POST = '(untitled)';

/**
 * Default fallback for unknown authors
 */
export const UNKNOWN_AUTHOR = 'unknown';

// Spaces, control characters and characters that display nothing (zero-width, Hangul filler,
// blank Braille pattern)
const INVISIBLE_TEXT_REGEX = /^[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]*$/u;

/**
 * Whether a title displays at least one character. The website trims titles, but the API
 * accepts any text, such as a single space.
 */
export function hasVisibleTitle(title: string | null | undefined): title is string {
  return !!title && !INVISIBLE_TEXT_REGEX.test(title);
}

/**
 * Format a post title with fallback for untitled posts
 */
export function formatPostTitle(title: string | null | undefined): string {
  return hasVisibleTitle(title) ? title : UNTITLED_POST;
}

/**
 * Format an author username with fallback for unknown authors
 */
export function formatAuthorUsername(username: string | null | undefined): string {
  return username || UNKNOWN_AUTHOR;
}

export function formatAuthorDashTitle(
  username: string | null | undefined,
  title: string | null | undefined,
): string {
  return `${formatAuthorUsername(username)}-${formatAuthorUsername(title)}`;
}

/**
 * Format a post display string as "<title> by @<username>"
 */
export function formatPostByAuthor(
  title: string | null | undefined,
  username: string | null | undefined,
): string {
  return `${formatPostTitle(title)} by @${formatAuthorUsername(username)}`;
}

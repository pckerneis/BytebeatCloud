import type { PostRow } from '../components/PostList';

/**
 * Post lists kept in memory for a few minutes, so that going back to a list shows it at once
 * without downloading its posts again. Reloading the site empties it.
 */
export const POST_LIST_TTL_MS = 5 * 60 * 1000;

interface PostList {
  posts: PostRow[];
  /** Last loaded page, from 0 */
  page: number;
  hasMore: boolean;
}

interface PostListEntry extends PostList {
  scrollY: number;
  /** When the first page was loaded: loading more pages does not keep a list for longer */
  loadedAt: number;
}

const entries = new Map<string, PostListEntry>();

function isFresh(entry: PostListEntry): boolean {
  return Date.now() - entry.loadedAt < POST_LIST_TTL_MS;
}

/** The result of some queries depends on the viewer, e.g. whether they favorited each post */
export function postListKey(viewerId: string | undefined, ...parts: string[]): string {
  return JSON.stringify([...parts, viewerId ?? null]);
}

export function getPostList(key: string): PostListEntry | null {
  const entry = entries.get(key);
  return entry && isFresh(entry) ? entry : null;
}

export function savePostList(key: string, list: PostList) {
  for (const [otherKey, entry] of entries) {
    if (!isFresh(entry)) entries.delete(otherKey);
  }
  // Once the first page is gone, e.g. after a write, the next ones alone are not worth keeping
  const previous = list.page > 0 ? entries.get(key) : undefined;
  if (list.page > 0 && !previous) return;
  entries.set(key, {
    ...list,
    scrollY: previous?.scrollY ?? 0,
    loadedAt: previous?.loadedAt ?? Date.now(),
  });
}

export function savePostListScroll(key: string, scrollY: number) {
  const entry = entries.get(key);
  if (entry) entry.scrollY = scrollY;
}

export function deletePostList(key: string) {
  entries.delete(key);
}

export function clearPostLists() {
  entries.clear();
  expressions.clear();
}

// Whole code of the posts that lists only hold the beginning of
const expressions = new Map<string, { loading: Promise<string>; loadedAt: number }>();

/** Returns the code of a post if it was loaded in the last minutes, or loads it */
export function keepExpression(postId: string, load: () => Promise<string>): Promise<string> {
  const kept = expressions.get(postId);
  if (kept && Date.now() - kept.loadedAt < POST_LIST_TTL_MS) return kept.loading;

  const entry = { loading: load(), loadedAt: Date.now() };
  expressions.set(postId, entry);
  // A failed load can be tried again
  entry.loading.catch(() => {
    if (expressions.get(postId) === entry) expressions.delete(postId);
  });
  return entry.loading;
}

/** Applies a favorite of the viewer to the lists, instead of loading them again */
export function updateFavoriteInPostLists(userId: string, postId: string, favorited: boolean) {
  for (const [key, entry] of entries) {
    const [kind, owner] = JSON.parse(key) as string[];
    if (kind === 'favorites' && owner === userId) {
      entries.delete(key);
      continue;
    }
    entry.posts = entry.posts.map((post) =>
      post.id === postId && !!post.favorited_by_current_user !== favorited
        ? {
            ...post,
            favorited_by_current_user: favorited,
            favorites_count: Math.max(0, (post.favorites_count ?? 0) + (favorited ? 1 : -1)),
          }
        : post,
    );
  }
}

// What changes the content of lists. Favorites are applied by updateFavoriteInPostLists.
const LIST_WRITES = new Set([
  'posts',
  'profiles',
  'follows',
  'blocked_users',
  'comments',
  'rpc/create_comment',
]);

/** Whether a request to the API can make the lists outdated */
export function changesPostLists(method: string, url: string): boolean {
  if (method === 'GET' || method === 'HEAD') return false;
  const path = new URL(url).pathname.split('/rest/v1/')[1];
  return path !== undefined && LIST_WRITES.has(path);
}

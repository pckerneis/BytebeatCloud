import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '../../src/components/PostList';
import {
  POST_LIST_TTL_MS,
  changesPostLists,
  clearPostLists,
  getPostList,
  postListKey,
  savePostList,
  savePostListScroll,
  updateFavoriteInPostLists,
} from '../../src/services/postListCache';

const post = (id: string, fields: Partial<PostRow> = {}) =>
  ({ id, favorites_count: 2, favorited_by_current_user: false, ...fields }) as PostRow;

const key = postListKey('me', 'explore', 'recent', '');

beforeEach(() => {
  vi.useFakeTimers();
  clearPostLists();
});
afterEach(() => vi.useRealTimers());

describe('post list cache', () => {
  it('keeps a list for five minutes after its first page, whatever is loaded next', () => {
    savePostList(key, { posts: [post('a')], page: 0, hasMore: true });
    savePostListScroll(key, 300);
    vi.advanceTimersByTime(POST_LIST_TTL_MS - 1000);
    savePostList(key, { posts: [post('a'), post('b')], page: 1, hasMore: false });
    expect(getPostList(key)).toMatchObject({ page: 1, hasMore: false, scrollY: 300 });

    vi.advanceTimersByTime(1000);
    expect(getPostList(key)).toBeNull();
  });

  it('does not bring back a cleared list when its next page arrives', () => {
    savePostList(key, { posts: [post('a')], page: 0, hasMore: true });
    clearPostLists();
    savePostList(key, { posts: [post('a'), post('b')], page: 1, hasMore: false });
    expect(getPostList(key)).toBeNull();
  });

  it('separates viewers', () => {
    savePostList(key, { posts: [post('a')], page: 0, hasMore: true });
    expect(getPostList(postListKey(undefined, 'explore', 'recent', ''))).toBeNull();
  });

  it('applies a favorite once, and drops the favorites of the viewer', () => {
    const mine = postListKey('me', 'favorites', 'me');
    const theirs = postListKey('me', 'favorites', 'them');
    for (const k of [key, mine, theirs]) {
      savePostList(k, { posts: [post('a'), post('b')], page: 0, hasMore: false });
    }
    updateFavoriteInPostLists('me', 'a', true);
    updateFavoriteInPostLists('me', 'a', true);

    expect(getPostList(mine)).toBeNull();
    for (const k of [key, theirs]) {
      expect(getPostList(k)?.posts).toEqual([
        post('a', { favorites_count: 3, favorited_by_current_user: true }),
        post('b'),
      ]);
    }
  });

  it('knows which requests change lists', () => {
    const api = 'https://x.supabase.co/rest/v1';
    expect(changesPostLists('PATCH', `${api}/posts?id=eq.1`)).toBe(true);
    expect(changesPostLists('POST', `${api}/rpc/create_comment`)).toBe(true);
    expect(changesPostLists('GET', `${api}/posts`)).toBe(false);
    expect(changesPostLists('POST', `${api}/rpc/get_global_feed`)).toBe(false);
    expect(changesPostLists('POST', `${api}/play_events`)).toBe(false);
    expect(changesPostLists('POST', 'https://x.supabase.co/auth/v1/token')).toBe(false);
  });
});

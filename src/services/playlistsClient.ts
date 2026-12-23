import type { PostRow } from '../components/PostList';
import { supabase } from '../lib/supabaseClient';
import { validateExpression } from '../utils/expression-validator';
import { shuffle } from '../utils/shuffle';
import { enrichWithTags } from '../utils/tags';

type PlaylistEntries = { post: PostRow }[];

const ENTRY_COLUMNS = 'position, post:posts_with_meta!playlist_entries_post_id_fkey!inner(*)';

/** Posts with an invalid expression must not be played */
function toPosts(entries: unknown): PostRow[] {
  return (entries as PlaylistEntries)
    .map((entry) => entry.post)
    .filter((post) => validateExpression(post.expression).valid);
}

/** All posts of a playlist, in its order. Drafts are only returned to their author. Null on error. */
export async function getPlaylistPosts(playlistId: string): Promise<PostRow[] | null> {
  const { data, error } = await supabase
    .from('playlist_entries')
    .select(ENTRY_COLUMNS)
    .eq('playlist_id', playlistId)
    .order('position', { ascending: true });

  if (error) {
    console.warn('Error loading playlist posts', error.message);
    return null;
  }

  return enrichWithTags(toPosts(data));
}

/** In random order, without drafts */
async function drawPostIds(playlistId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('playlist_entries')
    .select('post_id, post:posts_with_meta!playlist_entries_post_id_fkey!inner(is_draft)')
    .eq('playlist_id', playlistId)
    .eq('post.is_draft', false);

  if (error) {
    console.warn('Error loading playlist entries', error.message);
    return [];
  }

  return shuffle(data.map((entry) => entry.post_id as string));
}

const drawnPostIds = new Map<string, string[]>();

/**
 * Posts drawn at random from a playlist. Drafts and invalid expressions are left out.
 * The draw stays the same until the site is reloaded, so that going back to a page shows
 * the same posts.
 */
export async function getRandomPlaylistPosts(
  playlistId: string,
  count: number,
): Promise<PostRow[]> {
  let ids = drawnPostIds.get(playlistId);
  if (!ids) {
    // Some posts may be dropped below
    ids = (await drawPostIds(playlistId)).slice(0, count * 2);
    if (ids.length === 0) return [];
    drawnPostIds.set(playlistId, ids);
  }

  const { data, error } = await supabase
    .from('posts_with_meta')
    .select()
    .in('id', ids)
    .eq('is_draft', false);

  if (error) {
    console.warn('Error loading playlist posts', error.message);
    return [];
  }

  const posts = (data as PostRow[])
    .filter((post) => validateExpression(post.expression).valid)
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return enrichWithTags(posts.slice(0, count));
}

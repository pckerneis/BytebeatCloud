import type { PostRow } from '../components/PostList';
import { supabase } from '../lib/supabaseClient';
import { validateExpression } from '../utils/expression-validator';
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

/** Posts of a playlist, starting with its last entry. Drafts and invalid expressions are left out. */
export async function getLatestPlaylistPosts(
  playlistId: string,
  count: number,
): Promise<PostRow[]> {
  const { data, error } = await supabase
    .from('playlist_entries')
    .select(ENTRY_COLUMNS)
    .eq('playlist_id', playlistId)
    .eq('post.is_draft', false)
    .order('position', { ascending: false })
    // Some entries may be dropped below
    .limit(count * 2);

  if (error) {
    console.warn('Error loading playlist posts', error.message);
    return [];
  }

  return enrichWithTags(toPosts(data).slice(0, count));
}

import type { PostRow } from '../components/PostList';
import { supabase } from '../lib/supabaseClient';
import { validateExpression } from '../utils/expression-validator';

/** Posts of a playlist, starting with its last entry. Drafts and invalid expressions are left out. */
export async function getLatestPlaylistPosts(
  playlistId: string,
  count: number,
): Promise<PostRow[]> {
  const { data, error } = await supabase
    .from('playlist_entries')
    .select('position, post:posts_with_meta!playlist_entries_post_id_fkey!inner(*)')
    .eq('playlist_id', playlistId)
    .eq('post.is_draft', false)
    .order('position', { ascending: false })
    // Some entries may be dropped below
    .limit(count * 2);

  if (error) {
    console.warn('Error loading playlist posts', error.message);
    return [];
  }

  return (data as unknown as { post: PostRow }[])
    .map((entry) => entry.post)
    .filter((post) => validateExpression(post.expression).valid)
    .slice(0, count);
}

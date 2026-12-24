import type { PostRow } from '../components/PostList';
import { supabase } from '../lib/supabaseClient';
import { validateExpression } from '../utils/expression-validator';
import { toWordConditions } from '../utils/like';
import { shuffle } from '../utils/shuffle';
import { enrichWithTags } from '../utils/tags';

type PlaylistEntries = { post: PostRow }[];

export interface PlaylistSummary {
  id: string;
  title: string;
  description: string | null;
  updated_at: string;
  owner_username: string | null;
  postsCount: number;
  firstPostTitles: string[];
}

const FIRST_POSTS_COUNT = 2;

interface PlaylistSummariesOptions {
  ids?: string[];
  ownerId?: string;
  /** Public playlists are always returned. Those of this user are too, whatever their visibility. */
  viewerId?: string;
  /** Leaves out playlists without any post */
  nonEmpty?: boolean;
  /** Each word has to be in the title or the description */
  search?: string;
  /** First and last rows, both included */
  range?: [number, number];
}

/** Playlists as shown in lists, last updated first. Null on error. */
export async function getPlaylistSummaries({
  ids,
  ownerId,
  viewerId,
  nonEmpty = false,
  search = '',
  range,
}: PlaylistSummariesOptions): Promise<PlaylistSummary[] | null> {
  let query = supabase
    .from('playlists')
    .select(
      `id, title, description, updated_at,
      owner:profiles!playlists_owner_id_fkey(username),
      entries:playlist_entries(count),
      first:playlist_entries${nonEmpty ? '!inner' : ''}(
        post:posts!playlist_entries_post_id_fkey!inner(title)
      )`,
    )
    // Unlisted playlists can be read by anyone who has their link, but are only listed to their owner
    .or(viewerId ? `visibility.eq.public,owner_id.eq.${viewerId}` : 'visibility.eq.public')
    .eq('first.post.is_draft', false);
  if (ids) query = query.in('id', ids);
  if (ownerId) query = query.eq('owner_id', ownerId);
  for (const condition of toWordConditions(search, ['title', 'description'])) {
    query = query.or(condition);
  }

  let ordered = query
    .order('updated_at', { ascending: false })
    .order('position', { referencedTable: 'first' })
    .limit(FIRST_POSTS_COUNT, { referencedTable: 'first' });
  if (range) ordered = ordered.range(...range);

  const { data, error } = await ordered;
  if (error) {
    console.warn('Error loading playlists', error.message);
    return null;
  }

  return data.map((row: any) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    updated_at: row.updated_at,
    owner_username: row.owner?.username ?? null,
    postsCount: row.entries[0]?.count ?? 0,
    firstPostTitles: row.first.map((entry: any) => entry.post.title),
  }));
}

/** Listed playlists that contain a post. Null on error. */
export async function getPlaylistsOfPost(
  postId: string,
  viewerId?: string,
): Promise<PlaylistSummary[] | null> {
  const { data, error } = await supabase
    .from('playlist_entries')
    .select('playlist_id')
    .eq('post_id', postId);

  if (error) {
    console.warn('Error loading playlists of post', error.message);
    return null;
  }
  if (data.length === 0) return [];

  return getPlaylistSummaries({ ids: data.map((entry) => entry.playlist_id), viewerId });
}

const ENTRY_COLUMNS = 'position, post:posts_with_meta!playlist_entries_post_id_fkey!inner(*)';

/** Posts with an invalid expression must not be played */
function toPosts(entries: unknown): PostRow[] {
  return (entries as PlaylistEntries)
    .map((entry) => entry.post)
    .filter((post) => validateExpression(post.expression, post.mode).valid);
}

/** All posts of a playlist, in its order. Drafts are only returned to their author. Null on error. */
export async function getPlaylistPosts(playlistId: string): Promise<PostRow[] | null> {
  const { data, error } = await supabase
    .rpc('get_playlist_entries', { p_playlist_id: playlistId })
    .select(ENTRY_COLUMNS)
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
    .rpc('get_playlist_entries', { p_playlist_id: playlistId })
    .select('post_id, post:posts_with_meta!playlist_entries_post_id_fkey!inner(is_draft)');

  if (error) {
    console.warn('Error loading playlist entries', error.message);
    return [];
  }

  // Filtered here because the API cannot filter the result of a function on a joined table
  const entries = data as unknown as { post_id: string; post: { is_draft: boolean } }[];
  return shuffle(entries.filter(({ post }) => !post.is_draft).map((entry) => entry.post_id));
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
    .filter((post) => validateExpression(post.expression, post.mode).valid)
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return enrichWithTags(posts.slice(0, count));
}

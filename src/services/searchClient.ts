import { supabase } from '../lib/supabaseClient';
import type { Suggestion } from '../components/SuggestInput';
import { formatPostByAuthor } from '../utils/post-format';

/** LIKE wildcards typed by the user are matched literally */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

export async function suggestAuthors(text: string, limit = 8): Promise<Suggestion[]> {
  const { data } = await supabase
    .from('profiles')
    .select('username')
    .ilike('username', `%${escapeLike(text.replace(/^@/, ''))}%`)
    .order('username')
    .limit(limit);

  return (data ?? []).map(({ username }) => ({ value: username, label: `@${username}` }));
}

/** Authors and posts, for the "Fork of" filter */
export async function suggestForkSources(text: string): Promise<Suggestion[]> {
  const [authors, posts] = await Promise.all([
    suggestAuthors(text, 4),
    text.startsWith('@')
      ? []
      : supabase.rpc('search_posts', { query: text, page: 0, page_size: 6 }).then(({ data }) =>
          ((data ?? []) as { id: string; title: string; author_username: string }[]).map(
            (post) => ({
              value: post.id,
              label: formatPostByAuthor(post.title, post.author_username),
            }),
          ),
        ),
  ]);

  return [...authors.map(({ label }) => ({ value: label, label })), ...posts];
}

/** "title by @author", or null when the post does not exist */
export async function fetchPostLabel(postId: string): Promise<string | null> {
  const { data } = await supabase
    .from('posts_with_meta')
    .select('title, author_username')
    .eq('id', postId)
    .maybeSingle();

  return data ? formatPostByAuthor(data.title, data.author_username) : null;
}

/** Returns the first of these usernames that nobody has */
export async function findUnknownUsername(usernames: string[]): Promise<string | null> {
  for (const username of usernames) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', escapeLike(username))
      .limit(1);
    if (!error && data.length === 0) return username;
  }
  return null;
}

/** Number of published forks of a post, forks of forks included */
export async function countForks(postId: string): Promise<number> {
  const { count } = await supabase
    .rpc('get_post_lineage', { target_post_id: postId }, { count: 'exact', head: true })
    .eq('is_ancestor', false);

  return count ?? 0;
}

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

interface PostSource {
  title: string;
  author_username: string;
  created_at: string;
  published_at: string | null;
}

function getPublicationDate(post: PostSource): Date {
  return new Date(post.published_at ?? post.created_at);
}

/** An author can have several posts with the same title, so the date is part of the label */
function getPostLabel(post: PostSource): string {
  const date = getPublicationDate(post).toLocaleDateString('en-US', { dateStyle: 'medium' });
  return `${formatPostByAuthor(post.title, post.author_username)} (${date})`;
}

/** Authors and posts, for the "Fork of" filter */
export async function suggestForkSources(text: string): Promise<Suggestion[]> {
  const [authors, posts] = await Promise.all([
    suggestAuthors(text, 4),
    text.startsWith('@')
      ? []
      : supabase
          .rpc('search_posts', { query: text, page: 0, page_size: 10 })
          .then(({ data }) => (data ?? []) as (PostSource & { id: string; expression: string })[]),
  ]);

  return [
    ...authors.map(({ label }) => ({ value: label, label })),
    ...posts.map((post) => {
      const time = getPublicationDate(post).toLocaleTimeString('en-US', { timeStyle: 'short' });
      return {
        value: post.id,
        label: getPostLabel(post),
        // The start of the code is enough: the rest is cut to fit on one line
        detail: `${time} · ${post.expression.slice(0, 100)}`,
      };
    }),
  ];
}

/** "title by @author (date)", or null when the post does not exist */
export async function fetchPostLabel(postId: string): Promise<string | null> {
  const { data } = await supabase
    .from('posts_with_meta')
    .select('title, author_username, created_at, published_at')
    .eq('id', postId)
    .maybeSingle();

  return data ? getPostLabel(data) : null;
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

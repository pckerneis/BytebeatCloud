import type { PostRow } from '../components/PostList';
import { reportStartError, warmUpBytebeatEngine } from '../hooks/useBytebeatPlayer';
import { supabase } from '../lib/supabaseClient';
import { validateExpression } from '../utils/expression-validator';
import { keepExpression } from './postListCache';

/**
 * Columns of posts_with_meta for lists. Code over 2,000 characters is cut by the database, and
 * expression_truncated tells it: get the whole code from loadExpression before using it.
 */
const POST_LIST_COLUMNS = [
  'id',
  'title',
  'description',
  'expression:expression_preview',
  'expression_truncated',
  'is_draft',
  'sample_rate',
  'mode',
  'created_at',
  'published_at',
  'profile_id',
  'author_username',
  'origin_title',
  'origin_username',
  'favorites_count',
  'favorited_by_current_user',
  'comments_count',
  'fork_of_post_id',
  'is_fork',
  'is_weekly_winner',
  'license',
  'auto_skip_duration',
  'textmode_program',
  'category',
].join(',') as '*'; // Supabase cannot type a list of columns built at run time

const UNDEFINED_COLUMN = '42703';

/**
 * Runs a request for a list of posts with the columns that lists need. The site can be deployed
 * before the migration that adds the preview: until then, lists get the whole code.
 */
export async function selectPostList<R extends { error: { code: string } | null }>(
  request: (columns: '*') => PromiseLike<R>,
): Promise<R> {
  const result = await request(POST_LIST_COLUMNS);
  return result.error?.code === UNDEFINED_COLUMN ? request('*') : result;
}

type PostCode = Pick<PostRow, 'id' | 'expression' | 'expression_truncated'>;

/** Security: posts with an invalid expression are not listed. Cut code is checked when played. */
export function canBeListed(post: PostRow): boolean {
  return !!post.expression_truncated || validateExpression(post.expression, post.mode).valid;
}

/** The whole code of a post from a list. Throws when it cannot be loaded. */
export async function loadExpression(post: PostCode): Promise<string> {
  if (!post.expression_truncated) return post.expression;

  return keepExpression(post.id, async () => {
    const { data, error } = await supabase
      .from('posts')
      .select('expression')
      .eq('id', post.id)
      .single();
    if (error) throw new Error(error.message);
    return data.expression as string;
  });
}

/** Loads the code of the post that will probably be played next */
export function preloadExpression(post: PostCode) {
  // A failure is reported when the post is played
  loadExpression(post).catch(() => {});
}

let lastPlayRequest = 0;

/**
 * The code of a post that the visitor wants to hear. Null when it must not be played: it is
 * invalid, could not be loaded, or another post was asked for in the meantime.
 */
export async function loadExpressionToPlay(post: PostRow): Promise<string | null> {
  lastPlayRequest += 1;
  const request = lastPlayRequest;

  // Browsers only allow sound to start during a click, which is over once the code is loaded
  if (post.expression_truncated) void warmUpBytebeatEngine().catch(() => {});

  try {
    const expression = await loadExpression(post);
    if (request !== lastPlayRequest) return null;
    return validateExpression(expression, post.mode).valid ? expression : null;
  } catch (error) {
    console.warn('Error loading the code of a post', error);
    if (request === lastPlayRequest) {
      reportStartError(
        'Unable to load the code of this post. Check your connection and try again.',
      );
    }
    return null;
  }
}

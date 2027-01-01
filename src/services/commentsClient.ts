import { supabase } from '../lib/supabaseClient';

export interface EditedComment {
  id: string;
  content: string;
  edited_at: string | null;
}

/** Content is in stored format (mentions as @[userId]). The database checks the time limit. */
export async function updateComment(
  commentId: string,
  content: string,
): Promise<EditedComment | { error: string }> {
  const { data, error } = await supabase.rpc('update_comment', {
    p_comment_id: commentId,
    p_content: content,
  });

  if (error) {
    console.warn('Error editing comment', error.message);
    return { error: 'Failed to edit comment. Please try again.' };
  }
  return data as EditedComment | { error: string };
}

/** Only the author of the post can do it. Pinning a comment unpins the previous one. */
export async function setCommentPinned(
  commentId: string,
  pinned: boolean,
): Promise<{ id: string; pinned_at: string | null } | { error: string }> {
  const { data, error } = await supabase.rpc('set_comment_pinned', {
    p_comment_id: commentId,
    p_pinned: pinned,
  });

  if (error) {
    console.warn('Error pinning comment', error.message);
    return { error: `Failed to ${pinned ? 'pin' : 'unpin'} comment. Please try again.` };
  }
  return data as { id: string; pinned_at: string | null } | { error: string };
}

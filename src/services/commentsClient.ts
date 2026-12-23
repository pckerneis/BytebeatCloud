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

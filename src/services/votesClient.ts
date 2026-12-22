import { supabase } from '../lib/supabaseClient';

export async function castVote(userId: string, postId: string) {
  return supabase.from('votes').insert({ profile_id: userId, post_id: postId });
}

export async function removeVote(userId: string, postId: string) {
  return supabase.from('votes').delete().eq('profile_id', userId).eq('post_id', postId);
}

export interface MyWeeklyVotes {
  votedPostIds: string[];
  /** Votes received by the user's own entries, by post id */
  receivedVotes: Record<string, number>;
}

export async function getMyWeeklyVotes(): Promise<MyWeeklyVotes | null> {
  const { data, error } = await supabase.rpc('get_my_weekly_votes');
  if (error) {
    console.warn('Error loading votes', error.message);
    return null;
  }
  const rows = data as { post_id: string; is_own: boolean; votes_count: number | null }[];
  return {
    votedPostIds: rows.filter((row) => !row.is_own).map((row) => row.post_id),
    receivedVotes: Object.fromEntries(
      rows.filter((row) => row.is_own).map((row) => [row.post_id, row.votes_count ?? 0]),
    ),
  };
}

import { supabase } from '../lib/supabaseClient';

export async function castVote(userId: string, postId: string) {
  return supabase.from('votes').insert({ profile_id: userId, post_id: postId });
}

export async function removeVote(userId: string, postId: string) {
  return supabase.from('votes').delete().eq('profile_id', userId).eq('post_id', postId);
}

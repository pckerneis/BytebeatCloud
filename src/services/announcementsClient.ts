import { supabase } from '../lib/supabaseClient';

export interface Announcement {
  id: string;
  message: string;
}

/** Latest announcement that the signed-in user has not dismissed. */
export async function getMyAnnouncement(): Promise<Announcement | null> {
  const { data, error } = await supabase.rpc('get_my_announcement');
  if (error) {
    console.warn('Error loading announcement', error.message);
    return null;
  }
  return (data as Announcement[])[0] ?? null;
}

export async function dismissAnnouncement(userId: string, announcementId: string) {
  // It may already have been dismissed in another tab
  const { error } = await supabase
    .from('announcement_dismissals')
    .upsert(
      { profile_id: userId, announcement_id: announcementId },
      { onConflict: 'profile_id,announcement_id', ignoreDuplicates: true },
    );
  if (error) console.warn('Error dismissing announcement', error.message);
}

-- Unlisted playlists are read with their link, through get_playlist and get_playlist_entries
-- (migration 087). Queries on the tables only return public playlists and those of the user.

BEGIN;

ALTER POLICY "read playlists public or own" ON public.playlists
  USING (owner_id = auth.uid() OR visibility = 'public');

ALTER POLICY "read playlist entries public or own" ON public.playlist_entries
  USING (
    EXISTS (
      SELECT 1 FROM public.playlists p
      WHERE p.id = playlist_entries.playlist_id
        AND (p.owner_id = auth.uid() OR p.visibility = 'public')
    )
  );

COMMIT;

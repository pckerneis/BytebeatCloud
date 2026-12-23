-- The edit page of a playlist sent one request per post to save its order, through temporary
-- negative positions. An interrupted save left posts in the wrong order.

BEGIN;

-- Repair: a temporary position is the opposite of the place chosen by the owner
CREATE TEMP TABLE repaired_positions ON COMMIT DROP AS
SELECT id, row_number() OVER (PARTITION BY playlist_id ORDER BY abs(position), position) AS position
FROM public.playlist_entries
WHERE playlist_id IN (SELECT playlist_id FROM public.playlist_entries WHERE position < 0);

-- Deferrable: checked at the end of each statement, so that one update can reorder a playlist
DROP INDEX public.playlist_entries_unique_position_per_playlist;
ALTER TABLE public.playlist_entries
  ADD CONSTRAINT playlist_entries_unique_position_per_playlist
  UNIQUE (playlist_id, position) DEFERRABLE INITIALLY IMMEDIATE;

UPDATE public.playlist_entries e
SET position = r.position
FROM repaired_positions r
WHERE r.id = e.id;

-- Removes posts from a playlist and puts the others in the given order, all or nothing.
-- Posts missing from both lists, such as those hidden from the owner, are moved to the end.
-- Not SECURITY DEFINER: row level security only lets owners change their playlists.
CREATE FUNCTION public.save_playlist_entries(
  p_playlist_id uuid,
  p_post_ids uuid[],
  p_removed_post_ids uuid[] DEFAULT '{}'
) RETURNS void
LANGUAGE sql
SET search_path = public
AS $$
  DELETE FROM playlist_entries
  WHERE playlist_id = p_playlist_id AND post_id = ANY (p_removed_post_ids);

  UPDATE playlist_entries e
  SET position = o.position
  FROM (
    SELECT id, row_number() OVER (ORDER BY array_position(p_post_ids, post_id), position) AS position
    FROM playlist_entries
    WHERE playlist_id = p_playlist_id
  ) o
  WHERE o.id = e.id;
$$;

REVOKE EXECUTE ON FUNCTION public.save_playlist_entries(uuid, uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_playlist_entries(uuid, uuid[], uuid[]) TO authenticated;

-- Reading a playlist by its id, as its link does. Private playlists stay limited to their owner.
CREATE FUNCTION public.get_playlist(p_playlist_id uuid)
RETURNS SETOF public.playlists
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM playlists
  WHERE id = p_playlist_id AND (visibility <> 'private' OR owner_id = auth.uid());
$$;

CREATE FUNCTION public.get_playlist_entries(p_playlist_id uuid)
RETURNS SETOF public.playlist_entries
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.*
  FROM playlist_entries e
  JOIN get_playlist(p_playlist_id) p ON p.id = e.playlist_id;
$$;

COMMIT;

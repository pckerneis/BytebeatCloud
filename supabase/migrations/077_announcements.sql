-- Announcements shown in a banner to signed-in users, until each of them dismisses it.
-- How to publish one: see "Announcements" in supabase/README.md

BEGIN;

CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message text NOT NULL CHECK (trim(message) <> ''),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  CHECK (ends_at > starts_at)
);

COMMENT ON COLUMN public.announcements.message IS
'Plain text with links written as [label](/page) or [label](https://example.com).';
COMMENT ON COLUMN public.announcements.ends_at IS 'NULL: shown until dismissed.';

CREATE TABLE public.announcement_dismissals (
  announcement_id uuid NOT NULL REFERENCES public.announcements (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, announcement_id)
);

-- For the cascade when an announcement is deleted
CREATE INDEX announcement_dismissals_announcement_idx
  ON public.announcement_dismissals (announcement_id);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_dismissals ENABLE ROW LEVEL SECURITY;

-- Announcements are written from the SQL editor only
REVOKE ALL ON public.announcements, public.announcement_dismissals FROM anon, authenticated;
GRANT SELECT ON public.announcements TO authenticated;
GRANT SELECT, INSERT ON public.announcement_dismissals TO authenticated;
GRANT ALL ON public.announcements, public.announcement_dismissals TO service_role;

CREATE POLICY "Signed-in users can read current announcements" ON public.announcements
  FOR SELECT TO authenticated
  USING (starts_at <= now() AND (ends_at IS NULL OR ends_at > now()));

CREATE POLICY "Users can read their own dismissals" ON public.announcement_dismissals
  FOR SELECT TO authenticated
  USING (profile_id = (SELECT auth.uid()));

CREATE POLICY "Users can dismiss announcements for themselves" ON public.announcement_dismissals
  FOR INSERT TO authenticated
  WITH CHECK (profile_id = (SELECT auth.uid()));

-- Latest current announcement that the user has not dismissed. The policy above leaves out
-- the announcements that are not current.
CREATE FUNCTION public.get_my_announcement()
RETURNS TABLE (id uuid, message text)
LANGUAGE sql STABLE
AS $$
  SELECT a.id, a.message
  FROM public.announcements a
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.announcement_dismissals d
    WHERE d.announcement_id = a.id AND d.profile_id = (SELECT auth.uid())
  )
  ORDER BY a.starts_at DESC
  LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_announcement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_announcement() TO authenticated;

COMMIT;

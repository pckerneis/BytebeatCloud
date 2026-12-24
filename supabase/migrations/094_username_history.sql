-- Keep the previous usernames of each profile. Nothing recorded them until now: an update
-- replaced the old username for good.
--
-- The history is not public: only trusted roles (SQL editor, service role) can read it.
-- It is deleted with the profile.

BEGIN;

CREATE TABLE public.username_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  old_username text NOT NULL,
  -- Both are always set by the trigger. They can be null for older changes added by hand
  -- from other traces, where the date or the next username is not known.
  new_username text,
  changed_at timestamptz DEFAULT now(),
  -- Where a change added by hand comes from
  note text
);

CREATE INDEX username_changes_profile_id_idx ON public.username_changes (profile_id);
CREATE INDEX username_changes_old_username_idx ON public.username_changes (lower(old_username));

-- No policy: row level security refuses everything to the roles of the API
ALTER TABLE public.username_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.username_changes FROM anon, authenticated;

-- SECURITY DEFINER because users cannot write to the history themselves
CREATE FUNCTION public.record_username_change()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO username_changes (profile_id, old_username, new_username)
  VALUES (NEW.id, OLD.username, NEW.username);

  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_username_change() FROM PUBLIC, anon, authenticated;

-- The settings page sends the username each time it saves, even when it did not change
CREATE TRIGGER record_username_change
AFTER UPDATE OF username ON public.profiles
FOR EACH ROW
WHEN (OLD.username IS DISTINCT FROM NEW.username)
EXECUTE FUNCTION public.record_username_change();

COMMIT;

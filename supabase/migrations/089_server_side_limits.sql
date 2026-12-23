-- Values that only the site checked, and that requests sent directly to the API could choose.

BEGIN;

-- Plays and snippet uses: the date is always now, and nobody can act in the name of someone
-- else. Plays without a user stay allowed, for visitors.
CREATE FUNCTION public.check_usage_event()
RETURNS TRIGGER AS $$
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := now();
    IF NEW.profile_id IS NOT NULL THEN
      NEW.profile_id := auth.uid();
    END IF;
    IF TG_TABLE_NAME = 'play_events' THEN
      -- One day at most, for tabs left open
      NEW.duration_seconds := LEAST(NEW.duration_seconds, 86400);
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_usage_event
BEFORE INSERT ON public.play_events
FOR EACH ROW EXECUTE FUNCTION public.check_usage_event();

CREATE TRIGGER check_usage_event
BEFORE INSERT ON public.snippet_usages
FOR EACH ROW EXECUTE FUNCTION public.check_usage_event();

-- Same values as in src/constants.ts
ALTER TABLE public.posts
  DROP CONSTRAINT auto_skip_duration_positive_check,
  ADD CONSTRAINT auto_skip_duration_range_check CHECK (auto_skip_duration BETWEEN 10 AND 600);

ALTER TABLE public.playlists
  ADD CONSTRAINT playlists_description_check CHECK (char_length(description) <= 256);

COMMIT;

-- A theme can be reserved for a given week. The other themes are still drawn at random.
-- How to manage themes: see "Weekly challenge themes" in supabase/README.md

BEGIN;

ALTER TABLE public.theme_ideas
  ADD COLUMN scheduled_for date UNIQUE,
  -- A theme scheduled for another day would never be used
  ADD CONSTRAINT theme_ideas_scheduled_for_saturday
    CHECK (extract(isodow FROM scheduled_for) = 6);

COMMENT ON COLUMN public.theme_ideas.scheduled_for IS
'Saturday on which the challenge with this theme starts. NULL: drawn at random.';

CREATE OR REPLACE FUNCTION public.start_new_weekly_challenge()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_theme text;
    v_week_number integer;
    -- Saturday of the current week (Monday to Sunday), in UTC
    v_saturday date := date_trunc('week', now() AT TIME ZONE 'utc')::date + 5;
    -- The weekly cron runs at 20:05 UTC; we still want the challenge to start at 20:00 UTC.
    v_starts_at timestamptz := (v_saturday + time '20:00') AT TIME ZONE 'utc';
    v_ends_at timestamptz := v_starts_at + interval '7 days'; -- Next Saturday 20:00 UTC
    v_existing_id bigint;
BEGIN
    -- Guard: check if a challenge already exists for this time window
    SELECT id INTO v_existing_id
    FROM public.weekly_challenges
    WHERE starts_at = v_starts_at
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
        RAISE NOTICE 'Challenge already exists for this week (id: %). Skipping.', v_existing_id;
        RETURN;
    END IF;

    -- Theme scheduled for this week if there is one, otherwise a random unscheduled theme
    SELECT idea INTO v_theme
    FROM public.theme_ideas
    WHERE scheduled_for = v_saturday
       OR scheduled_for IS NULL
    ORDER BY scheduled_for NULLS LAST, random()
    LIMIT 1;

    IF v_theme IS NULL THEN
        RAISE WARNING 'No theme ideas available. Weekly challenge not created.';
        RETURN;
    END IF;

    -- Remove the theme idea
    DELETE FROM public.theme_ideas WHERE idea = v_theme;

    -- Compute next week number
    SELECT coalesce(max(week_number), 0) + 1
      INTO v_week_number
    FROM public.weekly_challenges;

    -- Insert challenge entry
    INSERT INTO public.weekly_challenges (week_number, theme, tag, starts_at, ends_at)
    VALUES (
        v_week_number,
        v_theme,
        'week' || v_week_number,
        v_starts_at,
        v_ends_at
    );
END;
$$;

-- Only the weekly cron (postgres) and trusted backend code start or finalize a challenge
REVOKE EXECUTE ON FUNCTION public.start_new_weekly_challenge() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.finalize_current_week() FROM PUBLIC, anon, authenticated;

COMMIT;

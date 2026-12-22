-- Votes for the weekly challenge, separate from favorites. Everyone can vote for a few
-- entries of the current week, and the entry with the most votes wins.
--
-- Weeks that already exist keep the favorites rule, including the one in progress when
-- this migration runs: the next week is the first one with votes.

BEGIN;

ALTER TABLE public.weekly_challenges
  ADD COLUMN votes_per_person integer CHECK (votes_per_person > 0);
ALTER TABLE public.weekly_challenges
  ALTER COLUMN votes_per_person SET DEFAULT 3;

COMMENT ON COLUMN public.weekly_challenges.votes_per_person IS
'Number of entries each person can vote for. NULL: the winner is the entry with the most favorites.';

-- Posts taking part in a challenge
CREATE FUNCTION public.get_weekly_entries(challenge_id bigint)
RETURNS SETOF public.posts
LANGUAGE sql STABLE
AS $$
  SELECT p.*
  FROM weekly_challenges wc
  JOIN tags t ON t.name = wc.tag
  JOIN post_tags pt ON pt.tag_id = t.id
  JOIN posts p ON p.id = pt.post_id
  WHERE wc.id = get_weekly_entries.challenge_id
    AND p.is_draft = false
    AND p.created_at >= wc.starts_at
    AND p.created_at < wc.ends_at;
$$;

-- The key is not (profile_id, post_id): the API would then see votes as a second link
-- between posts and profiles, and refuse "profiles(username)" on posts as ambiguous.
CREATE TABLE public.votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  -- Always set by the trigger below
  challenge_id bigint NOT NULL REFERENCES public.weekly_challenges(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, post_id)
);

CREATE INDEX votes_post_id_idx ON public.votes (post_id);
CREATE INDEX votes_challenge_id_idx ON public.votes (challenge_id);

CREATE FUNCTION public.check_vote()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_challenge weekly_challenges;
  v_author uuid;
BEGIN
  SELECT * INTO v_challenge FROM get_current_weekly_challenge();

  SELECT e.profile_id INTO v_author
  FROM get_weekly_entries(v_challenge.id) e
  WHERE e.id = NEW.post_id;

  IF v_author IS NULL OR v_challenge.votes_per_person IS NULL THEN
    RAISE EXCEPTION 'This post is not open to votes';
  END IF;

  IF v_author = NEW.profile_id THEN
    RAISE EXCEPTION 'You cannot vote for your own post';
  END IF;

  -- Two votes sent at the same time must not both take the last one
  PERFORM 1 FROM profiles WHERE id = NEW.profile_id FOR NO KEY UPDATE;

  -- A vote is given back when its post leaves the challenge
  IF (
    SELECT count(*)
    FROM votes v
    JOIN get_weekly_entries(v_challenge.id) e ON e.id = v.post_id
    WHERE v.profile_id = NEW.profile_id
  ) >= v_challenge.votes_per_person THEN
    RAISE EXCEPTION 'No votes left this week';
  END IF;

  NEW.challenge_id := v_challenge.id;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_check_vote
BEFORE INSERT ON public.votes
FOR EACH ROW EXECUTE FUNCTION public.check_vote();

ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;

-- Nobody can see who voted for what: the functions below only return totals
CREATE POLICY "Users can read their own votes"
ON public.votes FOR SELECT TO authenticated
USING (auth.uid() = profile_id);

CREATE POLICY "Users can vote as themselves"
ON public.votes FOR INSERT TO authenticated
WITH CHECK (auth.uid() = profile_id);

CREATE POLICY "Users can take back their votes until the challenge ends"
ON public.votes FOR DELETE TO authenticated
USING (
  auth.uid() = profile_id
  AND EXISTS (
    SELECT 1 FROM weekly_challenges wc WHERE wc.id = votes.challenge_id AND wc.ends_at > now()
  )
);

REVOKE ALL ON public.votes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.votes TO authenticated;
GRANT ALL ON public.votes TO service_role;

-- What the current user may know about this week's votes: the entries they voted for,
-- and the number of votes received by each of their own entries
CREATE FUNCTION public.get_my_weekly_votes()
RETURNS TABLE (post_id uuid, is_own boolean, votes_count integer)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id,
    e.profile_id = auth.uid(),
    CASE WHEN e.profile_id = auth.uid() THEN
      (SELECT count(*)::integer FROM votes v WHERE v.post_id = e.id)
    END
  FROM get_current_weekly_challenge() wc
  CROSS JOIN LATERAL get_weekly_entries(wc.id) e
  WHERE e.profile_id = auth.uid()
     OR EXISTS (SELECT 1 FROM votes v WHERE v.post_id = e.id AND v.profile_id = auth.uid());
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_weekly_votes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_weekly_votes() TO authenticated;

-- Entries of a challenge, best first:
--   1) highest number of votes, for weeks with votes
--   2) highest number of favorites (for weeks with votes, the author's own does not count)
--   3) if tied, earliest "last favorite" timestamp
--   4) if still tied (e.g. no favorites), earliest creation time
CREATE FUNCTION public.get_weekly_ranking(challenge_id bigint)
RETURNS TABLE (rank integer, post_id uuid, profile_id uuid, votes_count integer)
LANGUAGE sql STABLE
AS $$
  WITH entries AS (
    SELECT
      e.id, e.profile_id, e.created_at,
      CASE WHEN wc.votes_per_person IS NOT NULL THEN
        (SELECT count(*)::integer FROM votes v WHERE v.post_id = e.id)
      END AS votes_count,
      fav.count AS favorites_count,
      fav.last_at AS last_favorite_at
    FROM weekly_challenges wc
    CROSS JOIN LATERAL get_weekly_entries(wc.id) e
    CROSS JOIN LATERAL (
      SELECT count(*) AS count, max(f.created_at) AS last_at
      FROM favorites f
      WHERE f.post_id = e.id
        AND (wc.votes_per_person IS NULL OR f.profile_id <> e.profile_id)
    ) fav
    WHERE wc.id = get_weekly_ranking.challenge_id
  )
  SELECT
    (row_number() OVER (
      ORDER BY votes_count DESC, favorites_count DESC, last_favorite_at NULLS LAST, created_at
    ))::integer,
    id, entries.profile_id, entries.votes_count
  FROM entries;
$$;

-- It would reveal the votes of the week in progress
REVOKE EXECUTE ON FUNCTION public.get_weekly_ranking(bigint) FROM PUBLIC, anon, authenticated;

-- Top 3 of the last finished challenge, with votes. Empty when that week had no votes.
CREATE FUNCTION public.get_latest_weekly_podium()
RETURNS TABLE (post_id uuid, title text, author_username text, votes_count integer)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.title, author.username, r.votes_count
  FROM get_latest_weekly_challenge_winner() wc
  CROSS JOIN LATERAL get_weekly_ranking(wc.id) r
  JOIN posts p ON p.id = r.post_id
  JOIN profiles author ON author.id = p.profile_id
  WHERE r.votes_count > 0
  -- Favorites given since the end of the week can change the order of tied entries,
  -- but not the winner
  ORDER BY p.id = wc.winner_post_id DESC, r.rank
  LIMIT 3;
$$;

-- Same as in migration 026, except for the choice of the winner
CREATE OR REPLACE FUNCTION public.finalize_current_week()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_challenge record;
    v_winner uuid;
    v_winner_owner uuid;
BEGIN
    -- Find the challenge that just ended (ends_at <= now) and has no winner yet
    -- This ensures we finalize the correct challenge even if multiple exist
    SELECT *
      INTO v_challenge
    FROM public.weekly_challenges
    WHERE winner_post_id IS NULL
      AND ends_at <= now()
    ORDER BY ends_at DESC
    LIMIT 1;

    IF v_challenge IS NULL THEN
        RAISE NOTICE 'No challenge to finalize.';
        RETURN;
    END IF;

    SELECT r.post_id, r.profile_id
      INTO v_winner, v_winner_owner
    FROM public.get_weekly_ranking(v_challenge.id) r
    WHERE r.rank = 1;

    IF v_winner IS NULL THEN
        RETURN;
    END IF;

    UPDATE public.weekly_challenges
       SET winner_post_id = v_winner
     WHERE id = v_challenge.id;

    -- Notify the author, at most once per post
    INSERT INTO public.notifications (user_id, actor_id, event_type, post_id)
    SELECT v_winner_owner, v_winner_owner, 'weekly_winner', v_winner
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.notifications n
      WHERE n.user_id = v_winner_owner
        AND n.actor_id = v_winner_owner
        AND n.event_type = 'weekly_winner'
        AND n.post_id = v_winner
    );
END;
$$;

COMMIT;

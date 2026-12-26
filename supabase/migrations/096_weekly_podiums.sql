-- Podium of each finished challenge, for the Hall of Fame. It is saved when the winner is
-- chosen: computed later, it could still change, for example with new favorites on tied
-- entries, or when someone who voted deletes their account.

BEGIN;

CREATE TABLE public.weekly_podium_entries (
  challenge_id bigint NOT NULL REFERENCES public.weekly_challenges(id) ON DELETE CASCADE,
  rank integer NOT NULL CHECK (rank BETWEEN 1 AND 3),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  votes_count integer NOT NULL CHECK (votes_count > 0),
  PRIMARY KEY (challenge_id, rank)
);

CREATE INDEX weekly_podium_entries_post_id_idx ON public.weekly_podium_entries (post_id);

ALTER TABLE public.weekly_podium_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Everyone can read podiums"
ON public.weekly_podium_entries FOR SELECT TO anon, authenticated
USING (true);

REVOKE ALL ON public.weekly_podium_entries FROM anon, authenticated;
GRANT SELECT ON public.weekly_podium_entries TO anon, authenticated;
GRANT ALL ON public.weekly_podium_entries TO service_role;

-- With security_invoker, posts that the reader cannot see are left out
CREATE VIEW public.weekly_podiums WITH (security_invoker = on) AS
SELECT
  wc.week_number,
  e.rank,
  p.id AS post_id,
  p.title,
  author.username AS author_username,
  e.votes_count
FROM public.weekly_podium_entries e
JOIN public.weekly_challenges wc ON wc.id = e.challenge_id
JOIN public.posts p ON p.id = e.post_id
JOIN public.profiles author ON author.id = p.profile_id;

REVOKE ALL ON public.weekly_podiums FROM anon, authenticated;
GRANT SELECT ON public.weekly_podiums TO anon, authenticated, service_role;

-- Weeks with votes that are already over
INSERT INTO public.weekly_podium_entries (challenge_id, rank, post_id, votes_count)
SELECT
  wc.id,
  row_number() OVER (PARTITION BY wc.id ORDER BY r.post_id = wc.winner_post_id DESC, r.rank),
  r.post_id,
  r.votes_count
FROM public.weekly_challenges wc
CROSS JOIN LATERAL public.get_weekly_ranking(wc.id) r
WHERE wc.winner_post_id IS NOT NULL
  AND r.votes_count > 0
  AND r.rank <= 3;

-- Same result as before, read from the saved podium
DROP FUNCTION public.get_latest_weekly_podium();
CREATE FUNCTION public.get_latest_weekly_podium()
RETURNS SETOF public.weekly_podiums
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT podium.*
  FROM get_latest_weekly_challenge_winner() wc
  JOIN weekly_podiums podium ON podium.week_number = wc.week_number
  ORDER BY podium.rank;
$$;

-- Same as in migration 076, and saves the podium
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

    INSERT INTO public.weekly_podium_entries (challenge_id, rank, post_id, votes_count)
    SELECT v_challenge.id, r.rank, r.post_id, r.votes_count
    FROM public.get_weekly_ranking(v_challenge.id) r
    WHERE r.rank <= 3 AND r.votes_count > 0;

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

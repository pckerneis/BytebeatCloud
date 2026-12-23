-- Blocks hide posts and profiles both ways, but requests sent directly to the API could still
-- comment, add to favorites, follow and notify. The random feed also showed blocked users.

BEGIN;

-- The post must be visible to the user, which also leaves out the drafts of others
ALTER POLICY "Users can favorite posts as themselves" ON public.favorites
  WITH CHECK (
    auth.uid() = profile_id
    AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = favorites.post_id)
  );

ALTER POLICY "Users can follow others" ON public.follows
  WITH CHECK (
    auth.uid() = follower_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.blocked_users b
      WHERE (b.blocker_id = follows.follower_id AND b.blocked_id = follows.followed_id)
         OR (b.blocker_id = follows.followed_id AND b.blocked_id = follows.follower_id)
    )
  );

CREATE FUNCTION public.refuse_blocked_comment()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM posts p
    JOIN blocked_users b
      ON (b.blocker_id = p.profile_id AND b.blocked_id = NEW.author_id)
      OR (b.blocker_id = NEW.author_id AND b.blocked_id = p.profile_id)
    WHERE p.id = NEW.post_id
  ) THEN
    RAISE EXCEPTION 'Post not found';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER refuse_blocked_comment
BEFORE INSERT ON public.comments
FOR EACH ROW EXECUTE FUNCTION public.refuse_blocked_comment();

-- Covers all notifications, including mentions and replies on the posts of others
CREATE FUNCTION public.skip_blocked_notification()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM blocked_users b
    WHERE (b.blocker_id = NEW.user_id AND b.blocked_id = NEW.actor_id)
       OR (b.blocker_id = NEW.actor_id AND b.blocked_id = NEW.user_id)
  ) THEN
    RETURN NULL;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER skip_blocked_notification
BEFORE INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.skip_blocked_notification();

-- Same as in migration 075, without the posts hidden by a block: this function runs with the
-- rights of its owner, so row level security does not leave them out
CREATE OR REPLACE FUNCTION public.get_random_posts(count int DEFAULT 20, categories text[] DEFAULT NULL)
RETURNS SETOF posts_with_meta
LANGUAGE sql
SECURITY DEFINER
AS $$
  WITH picked AS MATERIALIZED (
    SELECT p.id
    FROM posts p
    WHERE p.is_draft = false
      AND (categories IS NULL OR coalesce(p.category, 'none') = ANY (categories))
      AND NOT EXISTS (
        SELECT 1
        FROM blocked_users b
        WHERE (b.blocker_id = auth.uid() AND b.blocked_id = p.profile_id)
           OR (b.blocker_id = p.profile_id AND b.blocked_id = auth.uid())
      )
    ORDER BY random()
    LIMIT get_random_posts.count
  )
  SELECT pwm.*
  FROM picked
  JOIN posts_with_meta pwm ON pwm.id = picked.id
  ORDER BY random();
$$;

COMMIT;

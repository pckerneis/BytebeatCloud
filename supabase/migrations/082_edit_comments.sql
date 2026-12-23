-- Let authors edit their comments for 15 minutes (#107).
--
-- Like creation, editing only goes through a function: the update policy on comments still
-- requires deleted_at to be set, so a direct API call can delete a comment but not rewrite
-- one that stays visible. created_at cannot be chosen by users either (no direct insert).

BEGIN;

ALTER TABLE public.comments ADD COLUMN edited_at timestamptz;

COMMENT ON COLUMN public.comments.edited_at IS
  'Last edit by the author, NULL if never edited. Previous versions are not kept.';

CREATE FUNCTION public.update_comment(p_comment_id uuid, p_content text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Same value as COMMENT_EDIT_MINUTES in src/constants.ts
  c_edit_window CONSTANT interval := interval '15 minutes';
  v_author_id uuid := auth.uid();
  v_comment public.comments%ROWTYPE;
  v_mention_ids uuid[];
  v_mentioned_user_id uuid;
  v_notif_hour int;
  v_mention_notif_hour int;
  v_mention_notif_day int;
BEGIN
  IF v_author_id IS NULL THEN
    RETURN json_build_object('error', 'Not authenticated');
  END IF;

  IF p_content IS NULL OR char_length(trim(p_content)) = 0 THEN
    RETURN json_build_object('error', 'Comment cannot be empty');
  END IF;

  IF char_length(p_content) > 256 THEN
    RETURN json_build_object('error', 'Comment is too long');
  END IF;

  SELECT c.* INTO v_comment
  FROM public.comments c
  JOIN public.posts p ON p.id = c.post_id
  WHERE c.id = p_comment_id
    AND c.author_id = v_author_id
    AND c.deleted_at IS NULL
    AND p.is_draft = false
  FOR UPDATE OF c;

  IF NOT FOUND THEN
    RETURN json_build_object('error', 'Comment not found');
  END IF;

  IF v_comment.created_at < now() - c_edit_window THEN
    RETURN json_build_object('error', 'Comments can only be edited for 15 minutes');
  END IF;

  v_mention_ids := public.extract_mention_ids(p_content);
  IF COALESCE(array_length(v_mention_ids, 1), 0) > 5 THEN
    RETURN json_build_object('error', 'Too many mentions - maximum 5 per comment');
  END IF;

  IF p_content <> v_comment.content THEN
    UPDATE public.comments
    SET content = p_content, edited_at = now()
    WHERE id = p_comment_id;

    -- Notify the people added by this edit, with the same limits as create_comment
    SELECT
      count(*) FILTER (WHERE created_at >= now() - interval '1 hour'),
      count(*) FILTER (
        WHERE event_type = 'comment_mention' AND created_at >= now() - interval '1 hour'
      ),
      count(*) FILTER (WHERE event_type = 'comment_mention')
    INTO v_notif_hour, v_mention_notif_hour, v_mention_notif_day
    FROM public.notifications
    WHERE actor_id = v_author_id
      AND created_at >= now() - interval '1 day';

    FOR v_mentioned_user_id IN
      SELECT p.id
      FROM public.profiles p
      WHERE p.id = ANY (v_mention_ids)
        AND p.id <> ALL (public.extract_mention_ids(v_comment.content))
        AND p.id <> v_author_id
        AND NOT EXISTS (
          SELECT 1
          FROM public.notifications n
          WHERE n.user_id = p.id
            AND n.actor_id = v_author_id
            AND n.event_type = 'comment_mention'
            AND n.post_id = v_comment.post_id
            AND n.created_at >= now() - interval '1 hour'
        )
    LOOP
      EXIT WHEN v_notif_hour >= 20 OR v_mention_notif_hour >= 10 OR v_mention_notif_day >= 50;

      INSERT INTO public.notifications (user_id, actor_id, event_type, post_id)
      VALUES (v_mentioned_user_id, v_author_id, 'comment_mention', v_comment.post_id);

      v_notif_hour := v_notif_hour + 1;
      v_mention_notif_hour := v_mention_notif_hour + 1;
      v_mention_notif_day := v_mention_notif_day + 1;
    END LOOP;
  END IF;

  RETURN (
    SELECT json_build_object('id', id, 'content', content, 'edited_at', edited_at)
    FROM public.comments
    WHERE id = p_comment_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_comment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_comment(uuid, text) TO authenticated;

COMMIT;

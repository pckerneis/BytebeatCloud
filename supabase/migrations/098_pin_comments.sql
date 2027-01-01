-- Let the author of a post pin one comment under it (#97).
--
-- Pinning only goes through a function: the update policy on comments requires deleted_at to
-- be set, so a direct API call cannot change pinned_at on a comment that stays visible.

BEGIN;

ALTER TABLE public.comments ADD COLUMN pinned_at timestamptz;

COMMENT ON COLUMN public.comments.pinned_at IS
  'When the author of the post pinned this comment, NULL if not pinned.';

-- One pinned comment per post. Deleting it makes room for another one.
CREATE UNIQUE INDEX comments_one_pinned_per_post_idx ON public.comments (post_id)
  WHERE pinned_at IS NOT NULL AND deleted_at IS NULL;

CREATE FUNCTION public.set_comment_pinned(p_comment_id uuid, p_pinned boolean)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_post_id uuid;
  v_pinned_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('error', 'Not authenticated');
  END IF;

  -- Locking the post makes simultaneous calls wait for each other
  SELECT p.id INTO v_post_id
  FROM public.posts p
  JOIN public.comments c ON c.post_id = p.id
  WHERE c.id = p_comment_id
    AND c.deleted_at IS NULL
    AND p.profile_id = auth.uid()
    AND p.is_draft = false
  FOR NO KEY UPDATE OF p;

  IF NOT FOUND THEN
    RETURN json_build_object('error', 'Comment not found');
  END IF;

  IF p_pinned THEN
    -- The new pin replaces the previous one
    UPDATE public.comments
    SET pinned_at = NULL
    WHERE post_id = v_post_id
      AND id <> p_comment_id
      AND pinned_at IS NOT NULL;
  END IF;

  UPDATE public.comments
  SET pinned_at = CASE WHEN p_pinned THEN COALESCE(pinned_at, now()) END
  WHERE id = p_comment_id
  RETURNING pinned_at INTO v_pinned_at;

  RETURN json_build_object('id', p_comment_id, 'pinned_at', v_pinned_at);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_comment_pinned(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_comment_pinned(uuid, boolean) TO authenticated;

COMMIT;

-- Computed columns for the lists of posts, which only show the beginning of long code. The
-- site loads the rest when a post is played. The API offers a function that takes a row of the
-- view as a column of that view, and of the feeds, which return its rows. They are only sent
-- when asked for, so nothing changes for other uses of the API.

BEGIN;

CREATE FUNCTION public.expression_preview(post public.posts_with_meta)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT left(post.expression, 2000);
$$;

CREATE FUNCTION public.expression_truncated(post public.posts_with_meta)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT length(post.expression) > 2000;
$$;

COMMIT;

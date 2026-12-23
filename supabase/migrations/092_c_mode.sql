-- C mode: the expression of the post is a C expression. The site refuses the ones that are not
-- valid C when saving, and never plays or lists them. The database only checks the name of the mode.
BEGIN;

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_mode_check;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_mode_check CHECK (
    mode = ANY (ARRAY['float'::text, 'uint8'::text, 'int8'::text, 'c'::text])
  );

COMMIT;

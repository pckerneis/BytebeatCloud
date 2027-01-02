-- Funcbeat mode: the expression of the post is code that returns a function of the time in seconds.
BEGIN;

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_mode_check;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_mode_check CHECK (
    mode = ANY (ARRAY['float'::text, 'uint8'::text, 'int8'::text, 'c'::text, 'funcbeat'::text])
  );

COMMIT;

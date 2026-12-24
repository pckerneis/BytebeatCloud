-- Fix: "+ Visualizer" adds a program without code, which was saved as is when the author wrote
-- nothing in it. These posts showed an empty frame, instead of their code in the feeds.
--
-- The site now saves them without a visualizer. This repairs the existing posts. Their dates do
-- not change, and nobody is notified.

UPDATE public.posts
SET textmode_program = NULL
WHERE textmode_program ->> 'code' !~ '\S';

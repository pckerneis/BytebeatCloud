-- Fix: only the frontend refused to fork a post whose license is "All rights reserved", so a
-- request sent directly to the API could still publish such a fork.
--
-- The link to the original post is now checked when a post is created, and can no longer be
-- changed afterwards: otherwise it could be added to a post that is already created. Trusted
-- roles (migrations, seed data, service role) are not restricted, and deleting the original
-- post still clears the link.

BEGIN;

CREATE FUNCTION public.check_fork_origin()
RETURNS TRIGGER AS $$
DECLARE
  origin_license text;
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.fork_of_post_id := OLD.fork_of_post_id;
    NEW.is_fork := OLD.is_fork;
    RETURN NEW;
  END IF;

  IF NEW.fork_of_post_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Row level security applies here: a draft of someone else or a post hidden by a block is
  -- not found, and neither is the new post itself. They must be refused too, because their
  -- license is unknown.
  SELECT license INTO origin_license
  FROM public.posts
  WHERE id = NEW.fork_of_post_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The original post was not found.';
  END IF;

  IF origin_license = 'all-rights-reserved' THEN
    RAISE EXCEPTION 'This post is all rights reserved and cannot be forked.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_fork_origin
BEFORE INSERT OR UPDATE ON public.posts
FOR EACH ROW EXECUTE FUNCTION public.check_fork_origin();

-- Repair the post declared as a fork of itself, which made get_post_lineage loop
UPDATE public.posts
SET fork_of_post_id = NULL, is_fork = false
WHERE fork_of_post_id = id;

COMMIT;

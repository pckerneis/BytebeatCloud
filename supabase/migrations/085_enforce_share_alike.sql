-- Same fix as migration 083 for the Share-Alike license: only the frontend made sure that a
-- fork of a "CC BY-SA" post keeps this license, so a request sent directly to the API could
-- publish such a fork under another one.
--
-- The license is checked when the fork is created, and when it is changed before the first
-- publication (after it, the license is already locked by set_published_at).

BEGIN;

CREATE OR REPLACE FUNCTION public.check_fork_origin()
RETURNS TRIGGER AS $$
DECLARE
  origin_license text;
  origin_found boolean;
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.fork_of_post_id := OLD.fork_of_post_id;
    NEW.is_fork := OLD.is_fork;

    IF NEW.license IS NOT DISTINCT FROM OLD.license THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.fork_of_post_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Row level security applies here: a draft of someone else or a post hidden by a block is
  -- not found, and neither is the new post itself
  SELECT license INTO origin_license
  FROM public.posts
  WHERE id = NEW.fork_of_post_id;
  origin_found := FOUND;

  IF TG_OP = 'INSERT' THEN
    -- Refused because the license of the original is unknown
    IF NOT origin_found THEN
      RAISE EXCEPTION 'The original post was not found.';
    END IF;

    IF origin_license = 'all-rights-reserved' THEN
      RAISE EXCEPTION 'This post is all rights reserved and cannot be forked.';
    END IF;
  ELSIF NOT origin_found THEN
    -- The original can be hidden since the fork was created, for example by blocking its
    -- author. A Share-Alike fork then keeps its license, in case the original requires it.
    origin_license := OLD.license;
  END IF;

  IF origin_license = 'cc-by-sa' AND NEW.license IS DISTINCT FROM 'cc-by-sa' THEN
    RAISE EXCEPTION 'This post is derived from a Share-Alike work and must keep its license (CC BY-SA).';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;

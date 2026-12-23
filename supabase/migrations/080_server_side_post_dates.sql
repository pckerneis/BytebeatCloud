-- Fix: the dates of a post could be chosen by its author through direct API access.
--
-- created_at, updated_at and published_at were only default values, so a request that
-- included them was accepted as is. A post was published with a creation date in 4713 BC,
-- which browsers cannot read. A publication date in the future would also have kept a post
-- at the top of the feeds, and a false creation date could move it into another weekly
-- challenge.
--
-- Dates sent through the API are now ignored rather than refused. Trusted roles (migrations,
-- seed data, service role) can still set them.

BEGIN;

CREATE OR REPLACE FUNCTION public.set_published_at_on_insert()
RETURNS TRIGGER AS $$
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.published_at := NULL;
  END IF;

  IF NEW.is_draft = false AND NEW.published_at IS NULL THEN
    NEW.published_at := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_published_at()
RETURNS TRIGGER AS $$
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := OLD.created_at;
    NEW.updated_at := OLD.updated_at;
    NEW.published_at := OLD.published_at;
  END IF;

  -- If transitioning from draft to public and published_at is not set
  IF OLD.is_draft = true AND NEW.is_draft = false AND NEW.published_at IS NULL THEN
    NEW.published_at := now();
  END IF;

  -- If post was already published (published_at is set), prevent license changes
  IF OLD.published_at IS NOT NULL AND NEW.license IS DISTINCT FROM OLD.license THEN
    RAISE EXCEPTION 'Cannot change license after post has been published';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Repair the posts dated before the site existed. The real creation date of a draft is
-- unknown, so it becomes the date of this migration.
UPDATE public.posts
SET created_at = COALESCE(published_at, now()),
    updated_at = COALESCE(published_at, now())
WHERE created_at < '2025-11-29';

COMMIT;

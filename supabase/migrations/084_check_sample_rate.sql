-- Fix: only the frontend limited the sample rate of a post, so a request sent directly to the
-- API could store any number. A post was published with a rate of -800000000 Hz.
--
-- The API now refuses rates outside the range offered by the editor (MIN_SAMPLE_RATE and
-- MAX_SAMPLE_RATE in src/model/expression.ts). Trusted roles (migrations, seed data, service
-- role) are not restricted.
--
-- This is a trigger rather than a CHECK constraint because a few published posts use rates
-- such as 1 Hz or 10 MHz on purpose. They play, so they keep their rate, and their authors
-- can still edit the rest of the post.

BEGIN;

CREATE FUNCTION public.check_sample_rate()
RETURNS TRIGGER AS $$
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.sample_rate IS NOT DISTINCT FROM OLD.sample_rate THEN
    RETURN NEW;
  END IF;

  -- IS NOT TRUE also refuses a missing rate
  IF (NEW.sample_rate BETWEEN 8000 AND 96000) IS NOT TRUE THEN
    RAISE EXCEPTION 'The sample rate must be between 8000 and 96000 Hz.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_sample_rate
BEFORE INSERT OR UPDATE ON public.posts
FOR EACH ROW EXECUTE FUNCTION public.check_sample_rate();

-- Repair the posts whose rate cannot be played. The player already falls back to 8000 Hz for
-- them, so they sound the same.
UPDATE public.posts
SET sample_rate = 8000
WHERE sample_rate <= 0;

COMMIT;

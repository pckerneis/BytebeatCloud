-- Same fix as migration 080 for playlists, snippets and favorites: their creation date, and
-- the update date of a new playlist, could be chosen by users through direct API access.
-- A playlist with an update date in the future would have stayed first in Explore.
--
-- Dates sent through the API are ignored rather than refused. Trusted roles (migrations,
-- seed data, service role) can still set them.

BEGIN;

CREATE FUNCTION public.ignore_client_dates()
RETURNS TRIGGER AS $$
BEGIN
  -- Not SECURITY DEFINER: current_user must be the role of the request
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.created_at := OLD.created_at;
    ELSE
      NEW.created_at := now();
      -- On update, set_playlists_updated_at already sets it
      IF TG_TABLE_NAME = 'playlists' THEN
        NEW.updated_at := now();
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.playlists
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.snippets
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.favorites
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

COMMIT;

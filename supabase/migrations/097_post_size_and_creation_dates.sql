-- 1. The size of a post was computed one character at a time, in a time that grows with the
--    square of its length: publishing a very long post could time out. Same result as in
--    migration 059, from a single regular expression.
-- 2. The server sets the remaining creation dates, as migration 081 does for playlists,
--    snippets and favorites.

BEGIN;

-- Size in bytes without the whitespace found outside strings. The capturing group is what must
-- be kept as is: an escaped character, or a string, which may be left open until the end.
CREATE OR REPLACE FUNCTION public.minified_byte_length(js text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT octet_length(regexp_replace(
    coalesce(js, ''),
    $re$(\\.|'(?:[^'\\]|\\.)*(?:'|\\?$)|"(?:[^"\\]|\\.)*(?:"|\\?$)|`(?:[^`\\]|\\.)*(?:`|\\?$))|[ \n\r\t]+$re$,
    '\1',
    'g'
  ));
$$;

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.follows
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.user_reports
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.report_notes
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.post_reports
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.post_report_notes
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.comment_reports
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

CREATE TRIGGER ignore_client_dates
BEFORE INSERT OR UPDATE ON public.comment_report_notes
FOR EACH ROW EXECUTE FUNCTION public.ignore_client_dates();

COMMIT;

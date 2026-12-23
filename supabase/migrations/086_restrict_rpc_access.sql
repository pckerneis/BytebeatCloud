-- Two functions run with the rights of their owner and must not trust what the API sends.

BEGIN;

-- update_post_tags is only meant for the trigger on posts. The trigger function now runs with
-- the rights of its owner, so that users no longer need to be allowed to call it.
ALTER FUNCTION public.trigger_update_post_tags() SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.update_post_tags(uuid, text) FROM PUBLIC, anon, authenticated;

-- Same search as in migration 062, but the user comes from the session. The current_user_id
-- parameter is ignored: it only remains for the versions of the site that still send it.
CREATE OR REPLACE FUNCTION public.search_snippets_ranked(
    search_query text DEFAULT '',
    current_user_id uuid DEFAULT NULL,
    page_size int DEFAULT 20,
    page_offset int DEFAULT 0
)
RETURNS TABLE (
    id uuid,
    name text,
    profile_id uuid,
    created_at timestamptz,
    description text,
    snippet text,
    is_public boolean,
    username text,
    usage_count bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        s.id,
        s.name,
        s.profile_id,
        s.created_at,
        s.description,
        s.snippet,
        s.is_public,
        p.username,
        COUNT(su.id) AS usage_count
    FROM public.snippets s
    LEFT JOIN public.snippet_usages su ON su.snippet_id = s.id
    LEFT JOIN public.profiles p ON p.id = s.profile_id
    WHERE
        (s.is_public = true OR s.profile_id = auth.uid())
        AND (
            search_query = ''
            OR s.name ILIKE '%' || search_query || '%'
            OR s.description ILIKE '%' || search_query || '%'
        )
    GROUP BY s.id, s.name, s.profile_id, s.created_at, s.description, s.snippet, s.is_public, p.username
    ORDER BY
        (s.profile_id IS NOT DISTINCT FROM auth.uid()) DESC,
        COUNT(su.id) DESC,
        s.created_at DESC
    LIMIT page_size
    OFFSET page_offset;
$$;

COMMIT;

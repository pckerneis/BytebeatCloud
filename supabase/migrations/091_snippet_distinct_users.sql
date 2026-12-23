-- Snippets are ranked by how many users inserted them, instead of how many times they were inserted.
-- Uses by deleted accounts no longer count.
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
        COUNT(DISTINCT su.profile_id) AS usage_count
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
        COUNT(DISTINCT su.profile_id) DESC,
        s.created_at DESC
    LIMIT page_size
    OFFSET page_offset;
$$;

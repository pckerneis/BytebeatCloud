-- Faster creator analytics. Both functions read every play event of the creator's posts from the table (over 100,000
-- rows for the most played creators) and could hit the statement timeout.

-- Building the index may take longer than the default timeout of the server.
SET statement_timeout = 0;

-- Contains every column the functions need, so they no longer read the table itself.
-- Plays cannot be recorded while it is being built.
CREATE INDEX IF NOT EXISTS "play_events_post_id_covering_idx" ON "public"."play_events" USING "btree" ("post_id")
    INCLUDE ("created_at", "duration_seconds", "profile_id");

-- Replaced by the index above
DROP INDEX IF EXISTS "public"."play_events_post_id_idx";

-- Never used by any query, but updated on each play
DROP INDEX IF EXISTS "public"."play_events_created_at_idx";

-- Reading from the index alone only works for rows seen by a recent vacuum. With the default setting (20% of new rows),
-- the table was vacuumed less than once a month.
ALTER TABLE "public"."play_events" SET (autovacuum_vacuum_insert_scale_factor = 0.02);

-- In both functions, plays are grouped by listener first. Counting listeners is then a plain count, which avoids sorting
-- all plays for COUNT(DISTINCT ...).
CREATE OR REPLACE FUNCTION "public"."get_creator_analytics"(
    "creator_id" "uuid",
    "period_days" integer DEFAULT 30
) RETURNS TABLE (
    "post_id" "uuid",
    "post_title" "text",
    "total_plays" bigint,
    "total_play_seconds" bigint,
    "unique_listeners" bigint,
    "plays_in_period" bigint,
    "play_seconds_in_period" bigint
)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT
        p.id AS post_id,
        p.title AS post_title,
        COALESCE(plays.total_plays, 0)::bigint AS total_plays,
        COALESCE(plays.total_play_seconds, 0)::bigint AS total_play_seconds,
        COALESCE(plays.unique_listeners, 0)::bigint AS unique_listeners,
        COALESCE(plays.plays_in_period, 0)::bigint AS plays_in_period,
        COALESCE(plays.play_seconds_in_period, 0)::bigint AS play_seconds_in_period
    FROM posts p
    LEFT JOIN LATERAL (
        SELECT
            SUM(l.plays) AS total_plays,
            SUM(l.seconds) AS total_play_seconds,
            COUNT(l.profile_id) AS unique_listeners,
            SUM(l.recent_plays) AS plays_in_period,
            SUM(l.recent_seconds) AS play_seconds_in_period
        FROM (
            SELECT
                pe.profile_id,
                COUNT(*) AS plays,
                SUM(pe.duration_seconds) AS seconds,
                COUNT(*) FILTER (WHERE pe.created_at >= now() - make_interval(days => period_days)) AS recent_plays,
                SUM(pe.duration_seconds) FILTER (WHERE pe.created_at >= now() - make_interval(days => period_days)) AS recent_seconds
            FROM play_events pe
            WHERE pe.post_id = p.id
            GROUP BY pe.profile_id
        ) l
    ) plays ON true
    WHERE p.profile_id = creator_id
    AND p.is_draft = false
    ORDER BY total_plays DESC;
$$;

CREATE OR REPLACE FUNCTION "public"."get_creator_stats"(
    "creator_id" "uuid",
    "period_days" integer DEFAULT 30
) RETURNS TABLE (
    "total_posts" bigint,
    "total_plays" bigint,
    "total_play_seconds" bigint,
    "unique_listeners" bigint,
    "plays_in_period" bigint,
    "play_seconds_in_period" bigint,
    "total_favorites" bigint
)
LANGUAGE "sql" STABLE SECURITY DEFINER
SET "search_path" TO 'public'
AS $$
    SELECT
        (SELECT COUNT(*) FROM posts p WHERE p.profile_id = creator_id AND p.is_draft = false) AS total_posts,
        COALESCE(SUM(l.plays), 0)::bigint AS total_plays,
        COALESCE(SUM(l.seconds), 0)::bigint AS total_play_seconds,
        COUNT(l.profile_id) AS unique_listeners,
        COALESCE(SUM(l.recent_plays), 0)::bigint AS plays_in_period,
        COALESCE(SUM(l.recent_seconds), 0)::bigint AS play_seconds_in_period,
        (SELECT COUNT(*) FROM favorites f JOIN posts fp ON fp.id = f.post_id WHERE fp.profile_id = creator_id) AS total_favorites
    FROM (
        SELECT
            pe.profile_id,
            COUNT(*) AS plays,
            SUM(pe.duration_seconds) AS seconds,
            COUNT(*) FILTER (WHERE pe.created_at >= now() - make_interval(days => period_days)) AS recent_plays,
            SUM(pe.duration_seconds) FILTER (WHERE pe.created_at >= now() - make_interval(days => period_days)) AS recent_seconds
        FROM posts p
        JOIN play_events pe ON pe.post_id = p.id
        WHERE p.profile_id = creator_id
        AND p.is_draft = false
        GROUP BY pe.profile_id
    ) l;
$$;

RESET statement_timeout;

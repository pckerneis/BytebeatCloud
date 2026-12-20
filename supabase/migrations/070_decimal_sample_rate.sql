-- Allow decimal sample rates, with a precision of 3 decimals (e.g. 35498.667).
--
-- Changing the type of posts.sample_rate requires dropping and recreating every
-- view and function that depends on it. Apart from the type of sample_rate,
-- their definitions are unchanged.
-- (weekly_hall_of_fame selects pwm.*, so it also picks up the columns added to
-- posts_with_meta since migration 024.)

BEGIN;

DROP FUNCTION IF EXISTS public.search_posts(text, integer, integer);
DROP FUNCTION IF EXISTS public.get_random_posts(integer);
DROP FUNCTION IF EXISTS public.get_global_feed(integer, integer);
DROP FUNCTION IF EXISTS public.get_personalized_feed(uuid, integer, integer);
DROP VIEW IF EXISTS public.weekly_hall_of_fame;
DROP VIEW IF EXISTS public.posts_with_meta;

-- 13 digits, so that any existing integer value fits
ALTER TABLE public.posts
  ALTER COLUMN sample_rate TYPE numeric(13, 3);

CREATE VIEW public.posts_with_meta WITH (security_invoker = on) AS
SELECT
    p.id,
    p.profile_id,
    p.title,
    p.expression,
    p.sample_rate,
    p.mode,
    p.is_draft,
    p.created_at,
    p.updated_at,
    p.fork_of_post_id,
    author.username        AS author_username,
    origin.title           AS origin_title,
    origin_author.username AS origin_username,
    coalesce(fav.count, 0) AS favorites_count,
    p.is_fork,
    p.description,
    EXISTS (
        SELECT 1
        FROM weekly_challenges wc
        WHERE wc.winner_post_id = p.id
    ) AS is_weekly_winner,
    p.license,
    p.published_at,
    coalesce(cmt.count, 0) AS comments_count,
    EXISTS (
        SELECT 1
        FROM favorites f
        WHERE f.post_id = p.id
          AND f.profile_id = auth.uid()
    ) AS favorited_by_current_user,
    p.auto_skip_duration,
    p.textmode_program
FROM posts p
         LEFT JOIN profiles author ON author.id = p.profile_id
         LEFT JOIN posts origin ON origin.id = p.fork_of_post_id
         LEFT JOIN profiles origin_author ON origin_author.id = origin.profile_id
         LEFT JOIN LATERAL (
    SELECT count(*)::integer AS count
    FROM favorites f
    WHERE f.post_id = p.id
    ) fav ON true
         LEFT JOIN LATERAL (
    SELECT count(*)::integer AS count
    FROM comments c
    WHERE c.post_id = p.id AND c.deleted_at IS NULL
    ) cmt ON true;

create or replace view public.weekly_hall_of_fame with (security_invoker = on) as
select
  wc.week_number,
  wc.theme,
  wc.starts_at,
  wc.ends_at,
  pwm.*
from weekly_challenges wc
join posts_with_meta pwm on pwm.id = wc.winner_post_id
where wc.winner_post_id is not null
order by wc.week_number desc;

-- Global feed: returns all posts_with_meta columns, ordered by computed score
CREATE OR REPLACE FUNCTION public.get_global_feed(
  page integer DEFAULT 0,
  page_size integer DEFAULT 20
) RETURNS SETOF posts_with_meta
LANGUAGE sql STABLE AS $$
select pwm.*
from posts_with_meta pwm
where pwm.is_draft = false
order by (
  (
    log(1 + pwm.favorites_count) * 1.2
    + log(1 + (select count(*) from follows where followed_id = pwm.profile_id)) * 0.8
  )
  * exp(-LEAST(extract(epoch from (now() - pwm.published_at)), 2592000) / 86400)
  -- Freshness boost: +10 at t=0, decays with half-life of ~40 min (2400 sec)
  + 10 * exp(-LEAST(extract(epoch from (now() - pwm.published_at)), 86400) / 2400)
) desc
limit page_size offset page * page_size;
$$;

-- Personalized feed: returns all posts_with_meta columns, ordered by computed score
CREATE OR REPLACE FUNCTION public.get_personalized_feed(
  viewer_id uuid,
  page integer DEFAULT 0,
  page_size integer DEFAULT 20
) RETURNS SETOF posts_with_meta
LANGUAGE sql STABLE AS $$
with direct_follows as (
  select followed_id
  from follows
  where follower_id = viewer_id
),
two_hop as (
  select f2.followed_id
  from follows f1
  join follows f2 on f2.follower_id = f1.followed_id
  where f1.follower_id = viewer_id
)
select pwm.*
from posts_with_meta pwm
where pwm.is_draft = false
order by (
  (
    log(1 + pwm.favorites_count) * 1.2
    + log(1 + (select count(*) from follows where followed_id = pwm.profile_id)) * 0.8
    + (case when pwm.profile_id in (select * from direct_follows) then 5 else 0 end)
    + (case when pwm.profile_id in (select * from two_hop) then 2 else 0 end)
  )
  * exp(-LEAST(extract(epoch from (now() - pwm.published_at)), 2592000) / 86400)
  -- Freshness boost: +10 at t=0, decays with half-life of ~40 min (2400 sec)
  + 10 * exp(-LEAST(extract(epoch from (now() - pwm.published_at)), 86400) / 2400)
) desc
limit page_size offset page * page_size;
$$;

CREATE OR REPLACE FUNCTION get_random_posts(count int DEFAULT 20)
RETURNS SETOF posts_with_meta
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM posts_with_meta
  WHERE is_draft = false
  ORDER BY random()
  LIMIT count;
$$;

CREATE FUNCTION public.search_posts(
  query text,
  page integer DEFAULT 0,
  page_size integer DEFAULT 20
) RETURNS TABLE(
  id uuid,
  profile_id uuid,
  title text,
  description text,
  expression text,
  sample_rate numeric,
  mode text,
  is_draft boolean,
  is_fork boolean,
  created_at timestamptz,
  updated_at timestamptz,
  published_at timestamptz,
  fork_of_post_id uuid,
  author_username text,
  origin_title text,
  origin_username text,
  favorites_count integer,
  comments_count integer,
  is_weekly_winner boolean,
  license text,
  auto_skip_duration integer,
  favorited_by_current_user boolean,
  textmode_program jsonb,
  rank float8
) LANGUAGE sql STABLE AS $$
  WITH tsq AS (
    SELECT websearch_to_tsquery('simple', unaccent(query)) AS q
  ),

  -- FTS results: exact + stemmed matches using the stored search_vector GIN index
  fts AS (
    SELECT
      pwm.id,
      pwm.profile_id,
      pwm.title,
      pwm.description,
      pwm.expression,
      pwm.sample_rate,
      pwm.mode::text,
      pwm.is_draft,
      pwm.is_fork,
      pwm.created_at,
      pwm.updated_at,
      pwm.published_at,
      pwm.fork_of_post_id,
      pwm.author_username,
      pwm.origin_title,
      pwm.origin_username,
      pwm.favorites_count,
      pwm.comments_count,
      pwm.is_weekly_winner,
      pwm.license::text,
      pwm.auto_skip_duration,
      pwm.favorited_by_current_user,
      pwm.textmode_program,
      10 + ts_rank_cd(p.search_vector, tsq.q, 4) AS rank
    FROM posts_with_meta pwm
    JOIN posts p ON p.id = pwm.id, tsq
    WHERE pwm.is_draft = false
      AND p.search_vector @@ tsq.q
  ),

  -- Trigram results: fuzzy title match for queries >= 4 chars, FTS hits excluded
  trgm AS (
    SELECT
      pwm.id,
      pwm.profile_id,
      pwm.title,
      pwm.description,
      pwm.expression,
      pwm.sample_rate,
      pwm.mode::text,
      pwm.is_draft,
      pwm.is_fork,
      pwm.created_at,
      pwm.updated_at,
      pwm.published_at,
      pwm.fork_of_post_id,
      pwm.author_username,
      pwm.origin_title,
      pwm.origin_username,
      pwm.favorites_count,
      pwm.comments_count,
      pwm.is_weekly_winner,
      pwm.license::text,
      pwm.auto_skip_duration,
      pwm.favorited_by_current_user,
      pwm.textmode_program,
      (1 + word_similarity(unaccent(query), unaccent(pwm.title)))::float8 AS rank
    FROM posts_with_meta pwm
    WHERE pwm.is_draft = false
      AND pwm.title IS NOT NULL
      AND length(trim(query)) >= 4
      AND unaccent(query) <% unaccent(pwm.title)                         -- uses GIN trigram index
      AND word_similarity(unaccent(query), unaccent(pwm.title)) >= 0.4   -- precision filter
      AND NOT EXISTS (SELECT 1 FROM fts WHERE fts.id = pwm.id)
  )

  SELECT
    c.id, c.profile_id, c.title, c.description, c.expression,
    c.sample_rate, c.mode, c.is_draft, c.is_fork,
    c.created_at, c.updated_at, c.published_at,
    c.fork_of_post_id, c.author_username, c.origin_title, c.origin_username,
    c.favorites_count, c.comments_count,
    c.is_weekly_winner, c.license, c.auto_skip_duration,
    c.favorited_by_current_user,
    c.textmode_program,
    c.rank
  FROM (
    SELECT * FROM fts
    UNION ALL
    SELECT * FROM trgm
  ) c
  ORDER BY c.rank DESC
  LIMIT page_size OFFSET page * page_size;
$$;

COMMIT;

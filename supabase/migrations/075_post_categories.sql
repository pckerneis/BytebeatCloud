-- Optional category of a post, chosen by its author. It tells why the post was
-- published, where tags tell what it is made of. Existing posts have none.
--
-- The feeds and the search accept a list of categories, where 'none' stands for posts
-- without a category. Without it, they return every post, as before. The previous
-- functions have to be dropped rather than kept as overloads, because calls without
-- the new parameter would be ambiguous.
-- Apart from the category, all definitions are unchanged since migrations 070
-- (views), 072 (feeds) and 074 (search_posts).

BEGIN;

ALTER TABLE public.posts
  ADD COLUMN category text,
  ADD CONSTRAINT posts_category_check
    CHECK (category IN ('track', 'cover', 'experiment', 'casual'));

-- The feeds now read the category of every published post: without it in the index,
-- they would read the posts table itself (see migration 072).
DROP INDEX IF EXISTS public.posts_published_feed_idx;
CREATE INDEX posts_published_feed_idx
  ON public.posts (published_at DESC)
  INCLUDE (id, profile_id, is_draft, category)
  WHERE is_draft = false;

CREATE OR REPLACE VIEW public.posts_with_meta WITH (security_invoker = on) AS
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
    p.textmode_program,
    p.category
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

DROP FUNCTION IF EXISTS public.get_global_feed(integer, integer);
DROP FUNCTION IF EXISTS public.get_personalized_feed(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.get_random_posts(integer);

CREATE FUNCTION public.get_global_feed(
  page integer DEFAULT 0,
  page_size integer DEFAULT 20,
  categories text[] DEFAULT NULL
) RETURNS SETOF posts_with_meta
LANGUAGE sql STABLE AS $$
with fav as (
  select post_id, count(*) as count
  from favorites
  group by post_id
),
followers as (
  select followed_id, count(*) as count
  from follows
  group by followed_id
),
ranked as (
  select
    p.id,
    p.published_at,
    (
      (
        log(1 + coalesce(fav.count, 0)) * 1.2
        + log(1 + coalesce(followers.count, 0)) * 0.8
      )
      * exp(-LEAST(extract(epoch from (now() - p.published_at)), 2592000) / 86400)
      -- Freshness boost: +10 at t=0, decays with half-life of ~40 min (2400 sec)
      + 10 * exp(-LEAST(extract(epoch from (now() - p.published_at)), 86400) / 2400)
    ) as score
  from posts p
  left join fav on fav.post_id = p.id
  left join followers on followers.followed_id = p.profile_id
  where p.is_draft = false
    and (categories is null or coalesce(p.category, 'none') = any (categories))
  order by score desc, p.published_at desc, p.id
  limit page_size offset page * page_size
)
select pwm.*
from ranked r
join posts_with_meta pwm on pwm.id = r.id
order by r.score desc, r.published_at desc, r.id;
$$;

CREATE FUNCTION public.get_personalized_feed(
  viewer_id uuid,
  page integer DEFAULT 0,
  page_size integer DEFAULT 20,
  categories text[] DEFAULT NULL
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
),
fav as (
  select post_id, count(*) as count
  from favorites
  group by post_id
),
followers as (
  select followed_id, count(*) as count
  from follows
  group by followed_id
),
ranked as (
  select
    p.id,
    p.published_at,
    (
      (
        log(1 + coalesce(fav.count, 0)) * 1.2
        + log(1 + coalesce(followers.count, 0)) * 0.8
        + (case when p.profile_id in (select followed_id from direct_follows) then 5 else 0 end)
        + (case when p.profile_id in (select followed_id from two_hop) then 2 else 0 end)
      )
      * exp(-LEAST(extract(epoch from (now() - p.published_at)), 2592000) / 86400)
      -- Freshness boost: +10 at t=0, decays with half-life of ~40 min (2400 sec)
      + 10 * exp(-LEAST(extract(epoch from (now() - p.published_at)), 86400) / 2400)
    ) as score
  from posts p
  left join fav on fav.post_id = p.id
  left join followers on followers.followed_id = p.profile_id
  where p.is_draft = false
    and (categories is null or coalesce(p.category, 'none') = any (categories))
  order by score desc, p.published_at desc, p.id
  limit page_size offset page * page_size
)
select pwm.*
from ranked r
join posts_with_meta pwm on pwm.id = r.id
order by r.score desc, r.published_at desc, r.id;
$$;

CREATE FUNCTION public.get_random_posts(count int DEFAULT 20, categories text[] DEFAULT NULL)
RETURNS SETOF posts_with_meta
LANGUAGE sql
SECURITY DEFINER
AS $$
  WITH picked AS MATERIALIZED (
    SELECT p.id
    FROM posts p
    WHERE p.is_draft = false
      AND (categories IS NULL OR coalesce(p.category, 'none') = ANY (categories))
    ORDER BY random()
    LIMIT get_random_posts.count
  )
  SELECT pwm.*
  FROM picked
  JOIN posts_with_meta pwm ON pwm.id = picked.id
  ORDER BY random();
$$;

DROP FUNCTION public.search_posts(
  text, integer, integer, text[], text, uuid, timestamptz, timestamptz, boolean, text
);

CREATE FUNCTION public.search_posts(
  query text DEFAULT '',
  page integer DEFAULT 0,
  page_size integer DEFAULT 20,
  by_authors text[] DEFAULT NULL,          -- usernames, any case: posts by any of them
  fork_of_author text DEFAULT NULL,        -- username, any case
  fork_of_post uuid DEFAULT NULL,
  published_from timestamptz DEFAULT NULL, -- inclusive
  published_before timestamptz DEFAULT NULL, -- exclusive
  only_forks boolean DEFAULT NULL,         -- false: originals only
  sort_by text DEFAULT NULL,               -- relevance, newest or favorites
  by_categories text[] DEFAULT NULL        -- 'none' for posts without a category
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
  category text,
  rank float8
) LANGUAGE sql STABLE
-- Compiling this query takes far longer than running it
SET jit = off
AS $$
  WITH RECURSIVE params AS MATERIALIZED (
    SELECT
      trim(q.text) <> '' AS has_text,
      websearch_to_tsquery('simple', unaccent(q.text)) AS words,
      -- Every word of the query as a prefix: 'bur':* & 'hu':*
      CASE WHEN plain THEN (
        SELECT to_tsquery(
          'simple',
          string_agg(
            '''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || ''':*',
            ' & '
          )
        )
        FROM unnest(to_tsvector('simple', unaccent(q.text)))
      ) END AS prefixes,
      -- LIKE wildcards typed by the user are matched literally
      CASE WHEN plain AND length(trim(q.text)) >= 3 THEN
        '%' || regexp_replace(unaccent(trim(q.text)), '([\\%_])', '\\\1', 'g') || '%'
      END AS title_pattern,
      CASE WHEN plain AND length(trim(q.text)) >= 4 THEN unaccent(q.text) END AS fuzzy,
      ARRAY(
        SELECT a.id
        FROM profiles a
        WHERE lower(a.username) IN (SELECT lower(name) FROM unnest(by_authors) AS name)
      ) AS author_ids
    -- Queries with operators ("exact phrase", -excluded, or) only match whole
    -- words: the other tiers would bring back what the operators rule out.
    FROM (
      SELECT coalesce(query, '') AS text, coalesce(query, '') !~* '"|(^|\s)-|\sor\s' AS plain
    ) q
  ),

  -- Forks, and forks of forks. Only computed when one of the fork filters is set.
  fork_tree AS (
    (
      SELECT f.id
      FROM posts f
      WHERE f.fork_of_post_id = fork_of_post AND f.is_draft = false
      UNION ALL
      SELECT f.id
      FROM posts parent
      JOIN posts f ON f.fork_of_post_id = parent.id
      WHERE f.is_draft = false
        AND parent.profile_id = (
          SELECT a.id FROM profiles a WHERE lower(a.username) = lower(fork_of_author)
        )
    )
    UNION
    SELECT f.id
    FROM fork_tree t
    JOIN posts f ON f.fork_of_post_id = t.id
    WHERE f.is_draft = false
  ),

  -- CASE stops at the first match, so a post gets its best tier. params columns
  -- are NULL when a tier does not apply, which never matches.
  matches AS (
    SELECT
      p.id,
      p.published_at,
      (CASE
        WHEN NOT params.has_text
          THEN 0
        WHEN p.search_vector @@ params.words
          THEN 10 + ts_rank_cd(p.search_vector, params.words, 4)
        WHEN p.search_vector @@ params.prefixes
          -- 32 scales the rank to 0..1, so that this tier stays below whole words
          THEN 6 + ts_rank_cd(p.search_vector, params.prefixes, 4 | 32)
        WHEN unaccent(p.title) ILIKE params.title_pattern
          THEN 4
        WHEN params.fuzzy <% unaccent(p.title)
          THEN 1 + word_similarity(params.fuzzy, unaccent(p.title))
      END)::float8 AS rank
    FROM posts p, params
    WHERE p.is_draft = false
      AND (by_authors IS NULL OR p.profile_id = ANY (params.author_ids))
      AND (published_from IS NULL OR p.published_at >= published_from)
      AND (published_before IS NULL OR p.published_at < published_before)
      -- A fork stays a fork when its original post is deleted
      AND (only_forks IS NULL OR p.is_fork = only_forks)
      AND (by_categories IS NULL OR coalesce(p.category, 'none') = ANY (by_categories))
      AND (
        (fork_of_author IS NULL AND fork_of_post IS NULL)
        OR p.id IN (SELECT t.id FROM fork_tree t)
      )
  ),

  sorted_matches AS (
    SELECT
      m.id,
      m.published_at,
      m.rank,
      (CASE coalesce(sort_by, 'relevance')
        WHEN 'relevance' THEN m.rank
        WHEN 'favorites' THEN (SELECT count(*) FROM favorites f WHERE f.post_id = m.id)
        ELSE 0
      END)::float8 AS sort_key
    FROM matches m
    WHERE m.rank IS NOT NULL
  ),

  -- Ties are common: date and id complete the order to keep pagination stable.
  -- They are also what sorts by newest, where every key is 0.
  page_matches AS (
    SELECT s.*
    FROM sorted_matches s
    ORDER BY s.sort_key DESC, s.published_at DESC NULLS LAST, s.id
    LIMIT page_size OFFSET page * page_size
  )

  SELECT
    pwm.id, pwm.profile_id, pwm.title, pwm.description, pwm.expression,
    pwm.sample_rate, pwm.mode::text, pwm.is_draft, pwm.is_fork,
    pwm.created_at, pwm.updated_at, pwm.published_at,
    pwm.fork_of_post_id, pwm.author_username, pwm.origin_title, pwm.origin_username,
    pwm.favorites_count, pwm.comments_count,
    pwm.is_weekly_winner, pwm.license::text, pwm.auto_skip_duration,
    pwm.favorited_by_current_user,
    pwm.textmode_program,
    pwm.category,
    pm.rank
  FROM page_matches pm
  JOIN posts_with_meta pwm ON pwm.id = pm.id
  ORDER BY pm.sort_key DESC, pm.published_at DESC NULLS LAST, pm.id;
$$;

COMMIT;

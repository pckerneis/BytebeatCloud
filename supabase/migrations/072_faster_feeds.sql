-- Make the feeds faster (they were about half of the database execution time).
--
-- get_global_feed, get_personalized_feed and get_random_posts used to build the
-- full posts_with_meta row (origin post, comments count, ...) of every published
-- post, only to return 20 of them. They now pick the ids of the page first, from
-- indexes, and only read posts_with_meta for these ids.
-- Signatures, scores and visibility rules are unchanged. Posts with equal scores
-- are now ordered by date then id, which keeps pagination stable.

BEGIN;

-- Holds every column that the feeds and the row level security policy of posts
-- need to rank published posts, so that the posts table itself is not read.
-- Also serves the "recent" tab, which orders by published_at.
CREATE INDEX IF NOT EXISTS posts_published_feed_idx
  ON public.posts (published_at DESC)
  INCLUDE (id, profile_id, is_draft)
  WHERE is_draft = false;

-- Profile pages, creator analytics
CREATE INDEX IF NOT EXISTS posts_profile_id_idx
  ON public.posts (profile_id);

-- Lineage, and ON DELETE SET NULL when a post is deleted
CREATE INDEX IF NOT EXISTS posts_fork_of_post_id_idx
  ON public.posts (fork_of_post_id)
  WHERE fork_of_post_id IS NOT NULL;

-- Tag pages: the primary key starts with post_id
CREATE INDEX IF NOT EXISTS post_tags_tag_id_idx
  ON public.post_tags (tag_id);

CREATE OR REPLACE FUNCTION public.get_global_feed(
  page integer DEFAULT 0,
  page_size integer DEFAULT 20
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
  order by score desc, p.published_at desc, p.id
  limit page_size offset page * page_size
)
select pwm.*
from ranked r
join posts_with_meta pwm on pwm.id = r.id
order by r.score desc, r.published_at desc, r.id;
$$;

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
  order by score desc, p.published_at desc, p.id
  limit page_size offset page * page_size
)
select pwm.*
from ranked r
join posts_with_meta pwm on pwm.id = r.id
order by r.score desc, r.published_at desc, r.id;
$$;

CREATE OR REPLACE FUNCTION public.get_random_posts(count int DEFAULT 20)
RETURNS SETOF posts_with_meta
LANGUAGE sql
SECURITY DEFINER
AS $$
  WITH picked AS MATERIALIZED (
    SELECT p.id
    FROM posts p
    WHERE p.is_draft = false
    ORDER BY random()
    LIMIT get_random_posts.count
  )
  SELECT pwm.*
  FROM picked
  JOIN posts_with_meta pwm ON pwm.id = picked.id
  ORDER BY random();
$$;

COMMIT;

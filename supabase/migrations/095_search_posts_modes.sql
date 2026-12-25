-- The search accepts a list of modes. Without it, posts in every mode match, as before.
-- The previous function has to be dropped rather than kept as an overload, because calls
-- without the new parameter would be ambiguous.
-- Apart from the mode, the definition is unchanged since migration 075.

BEGIN;

DROP FUNCTION public.search_posts(
  text, integer, integer, text[], text, uuid, timestamptz, timestamptz, boolean, text, text[]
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
  by_categories text[] DEFAULT NULL,       -- 'none' for posts without a category
  by_modes text[] DEFAULT NULL             -- uint8, int8, float or c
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
      AND (by_modes IS NULL OR p.mode = ANY (by_modes))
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

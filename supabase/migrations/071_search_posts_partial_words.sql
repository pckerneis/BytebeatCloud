-- Make search_posts find partial words (e.g. "bur" finds "burhuhruu"), see issue #72.
--
-- Results are now ranked in four tiers:
--   1. (10+) whole words in title or description (unchanged)
--   2. (6+)  beginning of words in title or description, any query length
--   3. (4)   query found anywhere in the title, queries >= 3 chars
--   4. (1+)  fuzzy title match, queries >= 4 chars (unchanged)
-- Queries with operators ("exact phrase", -excluded, or) only use the first tier.
--
-- Matching reads posts once, whatever the length of the query: the row level
-- security policy of posts already prevents the GIN indexes from being used for
-- anon and authenticated, since @@, ILIKE and <% are not leakproof.
-- posts_with_meta, which counts favorites and comments for each row, is only read
-- for the returned page.
-- The signature is unchanged.

CREATE OR REPLACE FUNCTION public.search_posts(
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
) LANGUAGE sql STABLE
-- Compiling this query takes far longer than running it
SET jit = off
AS $$
  WITH params AS MATERIALIZED (
    SELECT
      websearch_to_tsquery('simple', unaccent(query)) AS words,
      -- Every word of the query as a prefix: 'bur':* & 'hu':*
      CASE WHEN plain THEN (
        SELECT to_tsquery(
          'simple',
          string_agg(
            '''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || ''':*',
            ' & '
          )
        )
        FROM unnest(to_tsvector('simple', unaccent(query)))
      ) END AS prefixes,
      -- LIKE wildcards typed by the user are matched literally
      CASE WHEN plain AND length(trim(query)) >= 3 THEN
        '%' || regexp_replace(unaccent(trim(query)), '([\\%_])', '\\\1', 'g') || '%'
      END AS title_pattern,
      CASE WHEN plain AND length(trim(query)) >= 4 THEN unaccent(query) END AS fuzzy
    -- Queries with operators ("exact phrase", -excluded, or) only match whole
    -- words: the other tiers would bring back what the operators rule out.
    FROM (SELECT query !~* '"|(^|\s)-|\sor\s' AS plain) q
  ),

  -- CASE stops at the first match, so a post gets its best tier. params columns
  -- are NULL when a tier does not apply, which never matches.
  matches AS (
    SELECT
      p.id,
      p.published_at,
      (CASE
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
  ),

  -- Ties are common between partial matches: date and id complete the order to
  -- keep pagination stable.
  page_matches AS (
    SELECT m.id, m.published_at, m.rank
    FROM matches m
    WHERE m.rank IS NOT NULL
    ORDER BY m.rank DESC, m.published_at DESC NULLS LAST, m.id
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
    pm.rank
  FROM page_matches pm
  JOIN posts_with_meta pwm ON pwm.id = pm.id
  ORDER BY pm.rank DESC, pm.published_at DESC NULLS LAST, pm.id;
$$;

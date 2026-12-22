-- Demo data for local and test databases. Never run it against production.
--
-- Loaded after the migrations by `supabase start` (first start) and `supabase db reset`.
-- To sign in, request a magic link for one of the addresses below, then open it from
-- the local mailbox (http://127.0.0.1:54324): alice@example.com, bob@example.com,
-- carol@example.com, dave@example.com, erin@example.com.

-- Everything is in one DO block because the Supabase CLI parses all the statements of this file
-- before running any, so separate statements could not use the temporary tables.
DO $seed$
BEGIN

-- Users. The id of user N ends with N.
CREATE TEMP TABLE seed_users (n int, username text, bio text) ON COMMIT DROP;
INSERT INTO seed_users VALUES
  (1, 'alice', 'Tiny melodies and big sierpinski harmonies.'),
  (2, 'bob',   'Floatbeat, mostly kicks.'),
  (3, 'carol', 'I fork things.'),
  (4, 'dave',  NULL),
  (5, 'erin',  'New here!');

-- GoTrue cannot read users whose token columns are NULL, hence the empty strings.
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
SELECT
  '00000000-0000-0000-0000-000000000000',
  ('00000000-0000-4000-8000-00000000000' || n)::uuid,
  'authenticated', 'authenticated', username || '@example.com', '', now(),
  '', '', '', '',
  '{"provider": "email", "providers": ["email"]}', '{}',
  now() - interval '90 days', now()
FROM seed_users;

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
SELECT
  id::text, id,
  jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
  'email', created_at, now()
FROM auth.users
WHERE email LIKE '%@example.com';

-- tos_version must match CURRENT_TOS_VERSION in src/constants.ts, otherwise the app
-- asks these users to accept the terms again.
INSERT INTO public.profiles (id, username, bio, tos_version, tos_accepted_at, created_at)
SELECT
  ('00000000-0000-4000-8000-00000000000' || n)::uuid,
  username, bio, '2025-12-17-v1', now(), now() - interval '90 days'
FROM seed_users;

INSERT INTO public.follows (follower_id, followed_id)
SELECT
  ('00000000-0000-4000-8000-00000000000' || a)::uuid,
  ('00000000-0000-4000-8000-00000000000' || b)::uuid
FROM (VALUES (1, 2), (1, 3), (2, 1), (3, 1), (3, 2), (4, 1)) AS f (a, b);

-- Weekly challenges: two finished weeks and the current one (Saturday 20:00 UTC).
INSERT INTO public.weekly_challenges (week_number, theme, tag, starts_at, ends_at)
SELECT w, theme, 'week' || w, start_at - (3 - w) * interval '7 days', start_at - (2 - w) * interval '7 days'
FROM (VALUES (1, 'Bitcrush'), (2, 'Drone'), (3, 'Polyrhythm')) AS c (w, theme),
  LATERAL (
    SELECT (
      date_trunc('week', (now() AT TIME ZONE 'utc') - interval '5 days 20 hours')
      + interval '5 days 20 hours'
    ) AT TIME ZONE 'utc' AS start_at
  ) s;

DELETE FROM public.theme_ideas WHERE idea IN (SELECT theme FROM public.weekly_challenges);

-- Posts. The id of post N ends with N. Tags, mentions and notifications come from triggers.
CREATE TEMP TABLE seed_posts (
  n int, author int, title text, description text, expression text, mode text,
  sample_rate numeric, created_at timestamptz, is_draft boolean, fork_of int, license text
) ON COMMIT DROP;

INSERT INTO seed_posts VALUES
  (1, 1, 'Sierpinski harmony', 'The classic. #sierpinski #classic', 't & t >> 8', 'uint8', 8000, now() - interval '40 days', false, NULL, 'cc0'),
  (2, 1, 'Forty-two melody', '#classic #melody', 't * (42 & t >> 10)', 'uint8', 8000, now() - interval '30 days', false, NULL, 'cc-by'),
  (3, 2, 'Soft sine', 'Float mode at 44.1kHz #floatbeat', 'sin(2 * PI * 220 * t / 44100) * 0.4', 'float', 44100, now() - interval '20 days', false, NULL, 'cc-by-sa'),
  (4, 2, 'Kick loop', '#floatbeat #kick', 'sin(60 * sqrt(t % 24000 / 1000)) * (1 - t % 24000 / 24000)', 'float', 48000, now() - interval '3 days', false, NULL, 'all-rights-reserved'),
  (5, 3, 'Sierpinski harmony, slower', 'Fork of a post by @[00000000-0000-4000-8000-000000000001]', 't & t >> 9', 'uint8', 8000, now() - interval '2 days', false, 1, 'cc-by'),
  (6, 3, 'Sierpinski, slower and brighter', 'A fork of a fork', '(t & t >> 9) * 3', 'uint8', 8000, now() - interval '1 day', false, 5, 'cc-by'),
  (7, 4, 'Signed saw', 'int8 mode with a decimal sample rate', '(t * 3 & 255) - 128', 'int8', 35498.667, now() - interval '5 hours', false, NULL, 'cc-by'),
  (8, 1, 'Unfinished idea', '', 't * (t >> 5', 'uint8', 8000, now() - interval '1 hour', true, NULL, 'cc-by'),
  (9, 4, 'Textmode waves', 'Audio with an animated visualizer #textmode', 't * (t >> 11 & t >> 8 & 63)', 'uint8', 8000, now() - interval '4 hours', false, NULL, 'cc-by');

-- Challenge entries: weeks 1 and 2 have two entries, the current week has one.
INSERT INTO seed_posts
SELECT
  e.n, e.author, e.title, '#' || c.tag, e.expression, 'uint8', 8000,
  CASE WHEN c.week_number = 3 THEN least(c.starts_at + interval '1 hour', now()) ELSE c.starts_at + interval '1 day' END,
  false, NULL, 'cc-by'
FROM (VALUES
  (10, 1, 1, 'Crushed', '(t * 5 & t >> 7) & 240'),
  (11, 1, 2, 'Two bits left', '(t * 3 | t >> 6) & 192'),
  (12, 2, 3, 'Long hum', '(t & 127) + (t * 1.01 & 127)'),
  (13, 2, 4, 'Engine room', '(t & 63) + (t * 0.505 & 127)'),
  (14, 3, 2, 'Three against four', '(t % 3000 < 400) * 90 + (t % 4000 < 400) * 90')
) AS e (n, week, author, title, expression)
JOIN public.weekly_challenges c ON c.week_number = e.week;

-- Enough posts to scroll through several pages.
INSERT INTO seed_posts
SELECT
  100 + i, 1 + i % 4, 'Sketch ' || i, '#sketch',
  format('t * (%s & t >> %s)', 10 + i, 7 + i % 5),
  'uint8', 8000, now() - interval '45 days' - i * interval '6 hours', false, NULL, 'cc-by'
FROM generate_series(1, 60) AS i;

INSERT INTO public.posts (
  id, profile_id, title, description, expression, mode, sample_rate, is_draft,
  created_at, updated_at, published_at, is_fork, fork_of_post_id, license
)
SELECT
  ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid,
  ('00000000-0000-4000-8000-00000000000' || author)::uuid,
  title, description, expression, mode, sample_rate, is_draft,
  created_at, created_at, CASE WHEN NOT is_draft THEN created_at END,
  fork_of IS NOT NULL,
  ('00000000-0000-4000-9000-' || lpad(fork_of::text, 12, '0'))::uuid,
  license
FROM seed_posts
ORDER BY n;

UPDATE public.posts
SET textmode_program = jsonb_build_object(
  'code', 'module.exports.char = () => " .:-=+*#"[Math.floor(4 + 3.9 * Math.sin(x / 6 + frame / 10 + Math.sin(y / 3)))];',
  'cols', 80, 'rows', 25, 'fps', 30
)
WHERE id = '00000000-0000-4000-9000-000000000009';

-- Most posts have no category, as in production.
UPDATE public.posts p
SET category = c.category
FROM (VALUES
  (2, 'track'), (3, 'track'), (4, 'experiment'), (5, 'cover'), (7, 'casual'), (9, 'experiment')
) AS c (n, category)
WHERE p.id = ('00000000-0000-4000-9000-' || lpad(c.n::text, 12, '0'))::uuid;

INSERT INTO public.favorites (profile_id, post_id, created_at)
SELECT
  ('00000000-0000-4000-8000-00000000000' || u)::uuid, p.id, p.created_at + interval '10 minutes'
FROM (VALUES
  (2, 1), (3, 1), (4, 1), (5, 1), (3, 2), (1, 3), (1, 4), (3, 4), (5, 4), (1, 5), (1, 9),
  (2, 10), (3, 10), (3, 11), (1, 12), (3, 13), (5, 13)
) AS f (u, n)
JOIN public.posts p ON p.id = ('00000000-0000-4000-9000-' || lpad(f.n::text, 12, '0'))::uuid;

-- Votes of week 2, which is over: the trigger only accepts votes for the current week.
ALTER TABLE public.votes DISABLE TRIGGER trg_check_vote;
INSERT INTO public.votes (profile_id, post_id, challenge_id)
SELECT
  ('00000000-0000-4000-8000-00000000000' || v.u)::uuid,
  ('00000000-0000-4000-9000-' || lpad(v.n::text, 12, '0'))::uuid,
  c.id
FROM (VALUES (1, 13), (2, 13), (3, 13), (1, 12), (5, 12)) AS v (u, n)
JOIN public.weekly_challenges c ON c.week_number = 2;
ALTER TABLE public.votes ENABLE TRIGGER trg_check_vote;

-- Finished weeks get their winner (most votes, then most favorites), one week per call.
PERFORM public.finalize_current_week();
PERFORM public.finalize_current_week();

INSERT INTO public.votes (profile_id, post_id) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-9000-000000000014'),
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-9000-000000000014');

INSERT INTO public.comments (id, post_id, author_id, content, created_at, deleted_at, reply_to_comment_id) VALUES
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000002', 'Still the best one.', now() - interval '10 days', NULL, NULL),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000001', 'Thanks!', now() - interval '9 days', NULL, '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000004', 'Deleted comment', now() - interval '8 days', now() - interval '7 days', NULL),
  ('00000000-0000-4000-a000-000000000004', '00000000-0000-4000-9000-000000000004', '00000000-0000-4000-8000-000000000003', 'Nice punch.', now() - interval '1 day', NULL, NULL);

INSERT INTO public.playlists (id, owner_id, title, description, visibility) VALUES
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-8000-000000000001', 'Classics', 'Where it all started', 'public'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-8000-000000000001', 'To listen later', NULL, 'private');

INSERT INTO public.playlist_entries (playlist_id, post_id, position) VALUES
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-9000-000000000001', 0),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-9000-000000000002', 1),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-9000-000000000004', 0);

INSERT INTO public.snippets (name, profile_id, description, snippet, is_public) VALUES
  ('kick', '00000000-0000-4000-8000-000000000002', 'Pitch-swept sine', 'kick = p => sin(60 * sqrt(p % 24000 / 1000))', true),
  ('scratch', '00000000-0000-4000-8000-000000000001', '', 't >> 4 & 15', false);

INSERT INTO public.announcements (message) VALUES
  ('This is a demo announcement. [See what is new](/changelog) or [read the challenge rules](/about-weekly#voting).');

END
$seed$;

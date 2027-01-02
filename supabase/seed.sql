-- Demo data for local and test databases. Never run it against production.
--
-- Loaded after the migrations by `supabase start` (first start) and `supabase db reset`.
-- To sign in, request a magic link for one of the addresses below, then open it from
-- the local mailbox (http://127.0.0.1:54324): alice@example.com, bob@example.com,
-- carol@example.com, dave@example.com, erin@example.com, zoe@example.com,
-- the_longest_username_you_can_get@example.com.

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
  (5, 'erin',  'New here!'),
  (6, 'zoe',   'Long pieces, long playlists.'),
  (7, 'the_longest_username_you_can_get', NULL);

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

-- Extreme cases for layouts: long code, long titles, many tags, characters of several bytes.
INSERT INTO seed_posts
SELECT
  v.n, v.author, v.title, v.description, v.expression, v.mode, v.sample_rate,
  now() - (v.n - 199) * interval '7 hours', v.is_draft, v.fork_of, v.license
FROM (VALUES
  (200, 6, 'Night bus, full arrangement', 'Four sections, one minute each. #ambient #floatbeat #generative', $code$// Night bus
// Four chords, a bass, a lead and some rain
bpm = 84,
beat = t / 48000 * bpm / 60,
note = n => 440 * 2 ** ((n - 69) / 12),
saw = f => (t * f / 48000 % 1) * 2 - 1,
tri = f => abs(saw(f)) * 2 - 1,

// Chords
chords = [
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [48, 55, 60, 64],
  [55, 59, 62, 65],
],
chord = chords[floor(beat / 4) % 4],
pad = chord.reduce((sum, n, i) => sum + sin(2 * PI * note(n) * t / 48000 + sin(beat / 7 + i)), 0) / 4,

// Bass, on the first and third beats
bassEnv = exp(-(beat % 2) * 2),
bass = tri(note(chord[0] - 24)) * bassEnv,

// Lead, which comes in after 16 beats
pattern = [0, 2, 1, 3, 2, 1, 3, 0],
leadEnv = exp(-(beat * 2 % 1) * 5),
lead = beat < 16 ? 0 : sin(2 * PI * note(chord[pattern[floor(beat * 2) % 8]] + 12) * t / 48000) * leadEnv,

// Rain
rain = (random() - .5) * (.3 + .2 * sin(beat / 5)),

pad * .3 + bass * .35 + lead * .2 + rain * .1$code$, 'float', 48000, false, NULL, 'cc-by'),
  (201, 6, 'Four hundred notes', 'One very long table. #melody #longcode',
    '[' || (SELECT string_agg((ARRAY[1, 1.125, 1.25, 1.5, 1.6875, 2, 2.25, 2.5])[1 + (i * i / 3 + i / 5) % 8]::text, ', ' ORDER BY i) FROM generate_series(1, 400) AS i)
    || '][(t >> 10) % 400] * t & 127', 'uint8', 8000, false, NULL, 'cc-by'),
  (202, 7, 'A title that uses every one of the sixty-four characters allowed', 'The longest title and the longest username. #title', 't * (t >> 9 & 5)', 'uint8', 8000, false, NULL, 'cc-by-sa'),
  (203, 7, '', 'No title', 't * (t >> 7 & 9)', 'uint8', 8000, false, NULL, 'cc-by'),
  (204, 2, 'Tagged by everything', '#ambient #bass #chiptune #drone #glitch #melody #noise #percussion #techno #a-tag-of-30-characters-exactly', '(t >> 6 | t | t >> (t >> 16)) * 10 + (t >> 11 & 7)', 'uint8', 8000, false, NULL, 'cc-by'),
  (205, 3, 'No spaces at all', '#golf #chiptune #melody', '((t*("36364689"[t>>13&7]&15)/12&128)+(((((t>>12)^(t>>12)-2)%11*t)/4|t>>13)&127))/2+((t*("36364689"[t>>12&7]&15)/6&64)+((t>>9^(t>>9)-1^1)%13*t&31))/3+((t*(t>>11&3|1)&t>>7)&31)/4', 'uint8', 11025, false, NULL, 'cc-by'),
  (206, 5, '夜の雨 🌧️ été', 'Characters of several bytes. #日本 #rain', '/* 🌧️ La pluie, été comme hiver */ (random() * 40 & 31) + (t * (t >> 12 & 3) & 63)', 'uint8', 8000, false, NULL, 'cc-by'),
  (207, 5, 'Saw', 'As short as it gets #golf', 't', 'uint8', 8000, false, NULL, 'cc0'),
  (208, 2, 'Please do not fork', '#techno #kick #bass', 'k = sin(50 * sqrt(t % 22050 / 900)) * (1 - t % 22050 / 22050), h = (random() - .5) * (t % 11025 < 900) * .4, b = ((t * 55 / 44100 % 1) - .5) * (t % 22050 > 9000) * .5, k * .6 + h + b', 'float', 44100, false, NULL, 'all-rights-reserved'),
  (209, 1, 'Phrase book', 'Strings, templates and a regular expression #syntax #melody', $code$notes = "0 3 7 10 12 10 7 3".split(/\s+/).map(Number),
name = `step ${t >> 12 & 7}`, // Not heard, only here for its colors
step = parseInt(name.replace("step ", ""), 10),
ok = typeof step === "number" && !isNaN(step),
ok ? t * 2 ** (notes[step] / 12) & 63 : 0$code$, 'uint8', 8000, false, NULL, 'cc-by'),
  (210, 4, 'Four hundred notes, faster', 'Fork with the same long table #melody #longcode',
    '[' || (SELECT string_agg((ARRAY[1, 1.125, 1.25, 1.5, 1.6875, 2, 2.25, 2.5])[1 + (i * i / 3 + i / 5) % 8]::text, ', ' ORDER BY i) FROM generate_series(1, 400) AS i)
    || '][(t >> 9) % 400] * t & 127', 'uint8', 8000, false, 201, 'cc-by'),
  (211, 1, 'Draft in a playlist', 'Only its author sees it #drone', '(t & 127) + (t * 1.02 & 127)', 'uint8', 8000, true, NULL, 'cc-by'),
  (212, 4, 'Written in C', 'Ints wrap at 32 bits, and dividing them drops the decimals #c', 'a = t * (t >> 11 & 3) / 2, b = t / 3 * 4, (a & 127) + (b >> 2 & 63)', 'c', 8000, false, NULL, 'cc-by'),
  (213, 5, 'Written in funcbeat', 'Code that returns a function of the time in seconds #funcbeat', $code$const notes = [0, 3, 7, 10]
const freq = (n) => 220 * 2 ** (n / 12)

return (t, sampleRate) => {
  const beat = t * 4
  const decay = (1 - beat % 1) ** 2
  return sin(t * TAU * freq(notes[beat & 3])) * decay / 2
}$code$, 'funcbeat', 48000, false, NULL, 'cc-by')
) AS v (n, author, title, description, expression, mode, sample_rate, is_draft, fork_of, license);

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
  (2, 10), (3, 10), (3, 11), (1, 12), (3, 13), (5, 13),
  (1, 200), (2, 200), (3, 200), (4, 200), (5, 200), (7, 200), (1, 204), (6, 205), (2, 206), (1, 207)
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

INSERT INTO public.comments (id, post_id, author_id, content, created_at, edited_at, deleted_at, reply_to_comment_id, pinned_at) VALUES
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000002', 'Still the best one.', now() - interval '10 days', NULL, NULL, NULL, NULL),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000001', 'Thanks!', now() - interval '9 days', NULL, NULL, '00000000-0000-4000-a000-000000000001', NULL),
  ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000004', 'Deleted comment', now() - interval '8 days', NULL, now() - interval '7 days', NULL, NULL),
  ('00000000-0000-4000-a000-000000000004', '00000000-0000-4000-9000-000000000004', '00000000-0000-4000-8000-000000000003', 'Nice punch.', now() - interval '1 day', now() - interval '1 day' + interval '5 minutes', NULL, NULL, NULL),
  ('00000000-0000-4000-a000-000000000005', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000001', 'Update: best played at 8 kHz.', now() - interval '7 days', NULL, NULL, NULL, now() - interval '7 days');

-- The id of playlist N ends with N. Vercel previews show the first one on the homepage.
CREATE TEMP TABLE seed_playlists (
  n int, owner int, title text, description text, visibility text, posts int[]
) ON COMMIT DROP;

INSERT INTO seed_playlists VALUES
  (1, 1, 'Classics', 'Where it all started', 'public', ARRAY[1, 2, 5, 207, 204, 206, 202, 205, 209, 200]),
  (2, 1, 'To listen later', NULL, 'private', ARRAY[4, 208]),
  (3, 6, 'Everything I heard this year', 'More than eighty posts, to scroll for a while.', 'public',
    ARRAY[200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14]
    || (SELECT array_agg(100 + i ORDER BY i) FROM generate_series(1, 60) AS i)),
  (4, 7, 'A playlist title as long as the form allows, sixty-four in total',
    E'A description that fills all the room it is given, over several lines.\n\nFirst the slow ones, then the loud ones, then the ones that I cannot explain but keep coming back to.\n\nSuggestions are welcome in the comments of any of these posts, thanks!',
    'public', ARRAY[202, 203, 12, 13, 204]),
  (5, 2, 'Long code', 'Hundreds of notes and comments', 'public', ARRAY[201, 200, 210, 208, 205]),
  (6, 5, 'Nothing here yet', 'An empty playlist', 'public', ARRAY[]::int[]),
  (7, 5, 'One and only', NULL, 'public', ARRAY[207]),
  (8, 3, 'By link only', 'Not listed on Explore', 'unlisted', ARRAY[5, 6, 1]),
  (9, 1, 'Work in progress', 'Its author also sees a draft', 'public', ARRAY[2, 211, 209]),
  (10, 4, '🌙 夜 / nuit', NULL, 'public', ARRAY[206, 200, 12, 3]),
  (11, 3, 'Visuals', 'With a textmode visualizer', 'public', ARRAY[9, 7]);

-- Enough playlists for a second page on Explore.
INSERT INTO seed_playlists
SELECT
  100 + i, 1 + i % 6, 'Mixtape ' || i, CASE WHEN i % 3 = 0 THEN 'Sketches, volume ' || i END, 'public',
  (SELECT array_agg(101 + (i * 7 + k * 11) % 60 ORDER BY k) FROM generate_series(1, 1 + i % 9) AS k)
FROM generate_series(1, 25) AS i;

INSERT INTO public.playlists (id, owner_id, title, description, visibility, created_at, updated_at)
SELECT
  ('00000000-0000-4000-b000-' || lpad(n::text, 12, '0'))::uuid,
  ('00000000-0000-4000-8000-00000000000' || owner)::uuid,
  title, description, visibility::public.playlist_visibility,
  now() - n * interval '3 hours', now() - n * interval '3 hours'
FROM seed_playlists;

INSERT INTO public.playlist_entries (playlist_id, post_id, position)
SELECT
  ('00000000-0000-4000-b000-' || lpad(p.n::text, 12, '0'))::uuid,
  ('00000000-0000-4000-9000-' || lpad(e.post::text, 12, '0'))::uuid,
  e.position - 1
FROM seed_playlists p, unnest(p.posts) WITH ORDINALITY AS e (post, position);

INSERT INTO public.snippets (name, profile_id, description, snippet, is_public) VALUES
  ('kick', '00000000-0000-4000-8000-000000000002', 'Pitch-swept sine', 'kick = p => sin(60 * sqrt(p % 24000 / 1000))', true),
  ('scratch', '00000000-0000-4000-8000-000000000001', '', 't >> 4 & 15', false);

INSERT INTO public.announcements (message) VALUES
  ('This is a demo announcement. [See what is new](/changelog) or [read the challenge rules](/about-weekly#voting).');

END
$seed$;

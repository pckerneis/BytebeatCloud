/**
 * Exports the public posts and snippets of one user to capture/fixtures/<username>.json,
 * the data the changelog captures are made with.
 *
 *   SOURCE_SUPABASE_URL=... SOURCE_SUPABASE_ANON_KEY=... node capture/export-fixture.mjs pck404
 *
 * Use the public (anon) key: only what anyone can read on the site is exported. Forks and
 * posts that mention other users are left out, so the captures only show this user's work.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const username = process.argv[2];
const url = process.env.SOURCE_SUPABASE_URL;
const key = process.env.SOURCE_SUPABASE_ANON_KEY;
if (!username || !url || !key) {
  console.error(
    'Usage: SOURCE_SUPABASE_URL=... SOURCE_SUPABASE_ANON_KEY=... node capture/export-fixture.mjs <username>',
  );
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

const { data: profile, error: profileError } = await supabase
  .from('profiles')
  .select('id, username')
  .eq('username', username)
  .single();
if (profileError) throw profileError;

const { data: posts, error: postsError } = await supabase
  .from('posts')
  .select(
    'title, expression, description, mode, sample_rate, category, license, published_at, is_fork, textmode_program',
  )
  .eq('profile_id', profile.id)
  .eq('is_draft', false)
  .order('published_at', { ascending: false });
if (postsError) throw postsError;

const { data: snippets, error: snippetsError } = await supabase
  .from('snippets')
  .select('name, snippet, description')
  .eq('profile_id', profile.id)
  .eq('is_public', true);
if (snippetsError) throw snippetsError;

const mentions = /@\S/;
const own = posts.filter((post) => !post.is_fork && !mentions.test(post.description ?? ''));

const fixture = {
  username: profile.username,
  posts: own.map(({ is_fork: _isFork, textmode_program: _textmode, ...post }) => ({
    ...post,
    sample_rate: Number(post.sample_rate),
  })),
  // Visualizer programs are the user's own code, even on a fork.
  textmodePrograms: posts.map((post) => post.textmode_program).filter(Boolean),
  snippets,
};

const dir = join(import.meta.dirname, 'fixtures');
mkdirSync(dir, { recursive: true });
const path = join(dir, `${username}.json`);
writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
console.log(
  `${path}: ${fixture.posts.length} posts (${posts.length - own.length} left out), ` +
    `${fixture.textmodePrograms.length} textmode programs, ${snippets.length} snippets`,
);

import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const USER_EMAIL = 'e2e+api_limits@example.com';
const USER_USERNAME = 'e2e_api_limits';
const OTHER_EMAIL = 'e2e+api_limits_other@example.com';
const OTHER_USERNAME = 'e2e_api_limits_other';
const PASSWORD = 'password123';

let userId: string;
let otherId: string;
let postId: string;
let user: SupabaseClient;

test.beforeAll(async () => {
  userId = (await ensureTestUser({ email: USER_EMAIL, password: PASSWORD })).id;
  otherId = (await ensureTestUser({ email: OTHER_EMAIL, password: PASSWORD })).id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(USER_EMAIL, USER_USERNAME);
  await ensureTestUserProfile(OTHER_EMAIL, OTHER_USERNAME);
  await supabaseAdmin.from('posts').delete().in('profile_id', [userId, otherId]);

  const { data, error: postError } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: otherId,
      title: 'E2E api_limits',
      expression: 't',
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })
    .select('id')
    .single();
  expect(postError).toBeNull();
  postId = data!.id;

  user = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await user.auth.signInWithPassword({ email: USER_EMAIL, password: PASSWORD });
  expect(error).toBeNull();
});

test('Plays and snippet uses are recorded for the current user, now', async () => {
  const forged = { profile_id: otherId, created_at: '2001-01-01T00:00:00Z' };
  const { data: snippet } = await supabaseAdmin
    .from('snippets')
    .insert({ profile_id: otherId, name: 'e2e_api_limits', snippet: 'a=1', is_public: true })
    .select('id')
    .single();

  const play = await user
    .from('play_events')
    .insert({ ...forged, post_id: postId, duration_seconds: 1_000_000 });
  expect(play.error).toBeNull();
  const usage = await user.from('snippet_usages').insert({ ...forged, snippet_id: snippet!.id });
  expect(usage.error).toBeNull();

  const { data: plays } = await supabaseAdmin
    .from('play_events')
    .select('profile_id, created_at, duration_seconds')
    .eq('post_id', postId);
  const { data: usages } = await supabaseAdmin
    .from('snippet_usages')
    .select('profile_id, created_at')
    .eq('snippet_id', snippet!.id);
  await supabaseAdmin.from('snippets').delete().eq('id', snippet!.id);

  expect(plays!.map((row) => row.duration_seconds)).toEqual([86400]);
  for (const row of [plays![0], usages![0]]) {
    expect(row.profile_id).toBe(userId);
    expect(Date.now() - Date.parse(row.created_at)).toBeLessThan(60_000);
  }
});

test('Auto-skip durations and playlist descriptions out of range are refused', async () => {
  for (const auto_skip_duration of [9, 601]) {
    const { error } = await user.from('posts').insert({
      profile_id: userId,
      title: 'E2E api_limits',
      expression: 't',
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
      auto_skip_duration,
    });
    expect(error?.code).toBe('23514');
  }

  const { error } = await user
    .from('playlists')
    .insert({ owner_id: userId, title: 'E2E api_limits', description: 'a'.repeat(257) });
  expect(error?.code).toBe('23514');
});

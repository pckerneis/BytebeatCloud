import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const EMAIL = 'e2e+api_sample_rate@example.com';
const USERNAME = 'e2e_api_sample_rate';
const PASSWORD = 'password123';
const REFUSED = 'The sample rate must be between 8000 and 96000 Hz.';

let userId: string;
let user: SupabaseClient;

function newPost(sampleRate: number | null) {
  return {
    profile_id: userId,
    title: 'E2E API sample rate',
    expression: 't',
    is_draft: false,
    sample_rate: sampleRate,
    mode: 'uint8',
  };
}

test.beforeAll(async () => {
  userId = (await ensureTestUser({ email: EMAIL, password: PASSWORD })).id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(EMAIL, USERNAME);
  await supabaseAdmin.from('posts').delete().eq('profile_id', userId);

  user = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await user.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
  expect(error).toBeNull();
});

test.describe('Sample rates sent through the API', () => {
  test('are accepted within the range of the editor', async () => {
    for (const rate of [8000, 35498.667, 96000]) {
      const { error } = await user.from('posts').insert(newPost(rate));
      expect(error).toBeNull();
    }
  });

  test('are refused outside of it', async () => {
    for (const rate of [-800000000, 0, 7999.999, 96000.001, null]) {
      const { error } = await user.from('posts').insert(newPost(rate));
      expect(error?.message).toBe(REFUSED);
    }

    const { data } = await user.from('posts').insert(newPost(8000)).select('id').single();
    const { error } = await user.from('posts').update({ sample_rate: -1 }).eq('id', data!.id);
    expect(error?.message).toBe(REFUSED);
  });

  test('do not prevent editing an old post that is out of range', async () => {
    const { data } = await supabaseAdmin.from('posts').insert(newPost(1000)).select('id').single();

    const { data: edited, error } = await user
      .from('posts')
      .update({ title: 'Edited', sample_rate: 1000 })
      .eq('id', data!.id)
      .select('title, sample_rate')
      .single();
    expect(error).toBeNull();
    expect(edited).toEqual({ title: 'Edited', sample_rate: 1000 });
  });
});

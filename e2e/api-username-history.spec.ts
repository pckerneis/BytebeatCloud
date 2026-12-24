import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const EMAIL = 'e2e+username_history@example.com';
const PASSWORD = 'password123';
const FIRST = 'e2e_name_history_1';
const SECOND = 'e2e_name_history_2';

let userId: string;
let user: SupabaseClient;

async function readHistory() {
  const { data, error } = await supabaseAdmin
    .from('username_changes')
    .select('old_username, new_username')
    .eq('profile_id', userId)
    .order('id');
  expect(error).toBeNull();
  return data;
}

test.beforeAll(async () => {
  userId = (await ensureTestUser({ email: EMAIL, password: PASSWORD })).id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(EMAIL, FIRST);
  await supabaseAdmin.from('username_changes').delete().eq('profile_id', userId);

  user = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await user.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
  expect(error).toBeNull();
});

test.describe('Username history', () => {
  test('records changes of username only', async () => {
    const unchanged = await user
      .from('profiles')
      .update({ username: FIRST, bio: 'New bio' })
      .eq('id', userId);
    expect(unchanged.error).toBeNull();
    expect(await readHistory()).toEqual([]);

    const changed = await user.from('profiles').update({ username: SECOND }).eq('id', userId);
    expect(changed.error).toBeNull();
    expect(await readHistory()).toEqual([{ old_username: FIRST, new_username: SECOND }]);
  });

  test('cannot be read or changed by users', async () => {
    await user.from('profiles').update({ username: SECOND }).eq('id', userId);

    const read = await user.from('username_changes').select('id');
    expect(read.error).not.toBeNull();

    const removed = await user.from('username_changes').delete().eq('profile_id', userId);
    expect(removed.error).not.toBeNull();
    expect(await readHistory()).toHaveLength(1);
  });
});

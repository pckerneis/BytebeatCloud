import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const USER_EMAIL = 'e2e+api_blocks@example.com';
const USER_USERNAME = 'e2e_api_blocks';
const OTHER_EMAIL = 'e2e+api_blocks_other@example.com';
const OTHER_USERNAME = 'e2e_api_blocks_other';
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
  await supabaseAdmin.from('blocked_users').delete().in('blocker_id', [userId, otherId]);
  await supabaseAdmin.from('follows').delete().eq('follower_id', userId);
  await supabaseAdmin.from('notifications').delete().eq('actor_id', userId);

  const { data, error: postError } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: otherId,
      title: 'E2E api_blocks',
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

async function interact() {
  const comment = await user.rpc('create_comment', { p_post_id: postId, p_content: 'Hello' });
  const favorite = await user.from('favorites').insert({ profile_id: userId, post_id: postId });
  const follow = await user.from('follows').insert({ follower_id: userId, followed_id: otherId });
  const random = await user.rpc('get_random_posts', { count: 1000 });
  const { count: notifications } = await supabaseAdmin
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', otherId)
    .eq('actor_id', userId);

  return {
    comment: !comment.error,
    favorite: !favorite.error,
    follow: !follow.error,
    random: random.data.some((post: { id: string }) => post.id === postId),
    notifications,
  };
}

test('Users who are not blocked can interact through the API', async () => {
  expect(await interact()).toEqual({
    comment: true,
    favorite: true,
    follow: true,
    random: true,
    notifications: 3,
  });
});

for (const direction of ['by the author', 'by the user']) {
  test(`A block ${direction} also applies to the API`, async () => {
    const [blocker_id, blocked_id] =
      direction === 'by the author' ? [otherId, userId] : [userId, otherId];
    await supabaseAdmin.from('blocked_users').insert({ blocker_id, blocked_id });

    expect(await interact()).toEqual({
      comment: false,
      favorite: false,
      follow: false,
      random: false,
      notifications: 0,
    });
  });
}

test('A mention does not notify a user who blocked its author', async () => {
  await supabaseAdmin.from('blocked_users').insert({ blocker_id: otherId, blocked_id: userId });

  const { error } = await user.from('posts').insert({
    profile_id: userId,
    title: 'E2E mention',
    description: `@[${otherId}]`,
    expression: 't',
    is_draft: false,
    sample_rate: 8000,
    mode: 'uint8',
  });
  expect(error).toBeNull();

  const { data } = await supabaseAdmin.from('notifications').select('id').eq('actor_id', userId);
  expect(data).toEqual([]);
});

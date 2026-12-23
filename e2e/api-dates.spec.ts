import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const TEST_USER_EMAIL = 'e2e+post_dates@example.com';
const TEST_USER_PASSWORD = 'password123';
const TEST_USERNAME = 'e2e_post_dates_user';

const DISTANT_PAST = '4713-01-01 00:00:00+00 BC';
const FUTURE = '2100-01-01T00:00:00Z';

let testUserId: string;
let author: SupabaseClient;

function newPost(isDraft: boolean) {
  return {
    profile_id: testUserId,
    title: 'E2E post dates',
    expression: 't',
    is_draft: isDraft,
    sample_rate: 8000,
    mode: 'uint8',
  };
}

async function readDates(id: string) {
  const { data, error } = await supabaseAdmin
    .from('posts')
    .select('created_at, updated_at, published_at')
    .eq('id', id)
    .single();
  expect(error).toBeNull();
  return data!;
}

function expectRecent(date: string | null) {
  // The clocks of the database and of the tests can differ a little
  expect(Math.abs(Date.now() - new Date(date ?? NaN).getTime())).toBeLessThan(60_000);
}

test.beforeAll(async () => {
  const user = await ensureTestUser({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  testUserId = user.id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
  await supabaseAdmin.from('posts').delete().eq('profile_id', testUserId);
  await supabaseAdmin.from('playlists').delete().eq('owner_id', testUserId);
  await supabaseAdmin.from('snippets').delete().eq('profile_id', testUserId);

  author = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await author.auth.signInWithPassword({
    email: TEST_USER_EMAIL,
    password: TEST_USER_PASSWORD,
  });
  expect(error).toBeNull();
});

test.describe('Post dates sent through the API', () => {
  test('are ignored when creating a post', async () => {
    const { data, error } = await author
      .from('posts')
      .insert({
        ...newPost(false),
        created_at: DISTANT_PAST,
        updated_at: DISTANT_PAST,
        published_at: FUTURE,
      })
      .select('id')
      .single();
    expect(error).toBeNull();

    const dates = await readDates(data!.id);
    expectRecent(dates.created_at);
    expectRecent(dates.updated_at);
    expectRecent(dates.published_at);
  });

  test('are ignored when editing and publishing a post', async () => {
    const { data, error } = await author
      .from('posts')
      .insert({ ...newPost(true), published_at: FUTURE })
      .select('id')
      .single();
    expect(error).toBeNull();
    const draftDates = await readDates(data!.id);
    expect(draftDates.published_at).toBeNull();

    const { error: publishError } = await author
      .from('posts')
      .update({
        is_draft: false,
        created_at: DISTANT_PAST,
        updated_at: DISTANT_PAST,
        published_at: FUTURE,
      })
      .eq('id', data!.id);
    expect(publishError).toBeNull();
    const publishedDates = await readDates(data!.id);
    expect(publishedDates.created_at).toBe(draftDates.created_at);
    expect(publishedDates.updated_at).toBe(draftDates.updated_at);
    expectRecent(publishedDates.published_at);

    const { error: editError } = await author
      .from('posts')
      .update({ published_at: null })
      .eq('id', data!.id);
    expect(editError).toBeNull();
    expect(await readDates(data!.id)).toEqual(publishedDates);
  });
});

test.describe('Other dates sent through the API', () => {
  test('are ignored for playlists', async () => {
    const { data, error } = await author
      .from('playlists')
      .insert({
        owner_id: testUserId,
        title: 'E2E dates',
        created_at: DISTANT_PAST,
        updated_at: FUTURE,
      })
      .select('id, created_at, updated_at')
      .single();
    expect(error).toBeNull();
    expectRecent(data!.created_at);
    expectRecent(data!.updated_at);

    const { data: edited, error: editError } = await author
      .from('playlists')
      .update({ created_at: DISTANT_PAST, updated_at: FUTURE })
      .eq('id', data!.id)
      .select('created_at, updated_at')
      .single();
    expect(editError).toBeNull();
    expect(edited!.created_at).toBe(data!.created_at);
    expectRecent(edited!.updated_at);
  });

  test('are ignored for snippets', async () => {
    const { data, error } = await author
      .from('snippets')
      .insert({
        profile_id: testUserId,
        name: 'E2E dates',
        snippet: 't',
        created_at: DISTANT_PAST,
      })
      .select('id, created_at')
      .single();
    expect(error).toBeNull();
    expectRecent(data!.created_at);

    const { data: edited, error: editError } = await author
      .from('snippets')
      .update({ created_at: DISTANT_PAST })
      .eq('id', data!.id)
      .select('created_at')
      .single();
    expect(editError).toBeNull();
    expect(edited!.created_at).toBe(data!.created_at);
  });

  test('are ignored for favorites', async () => {
    const { data: post, error: postError } = await author
      .from('posts')
      .insert(newPost(false))
      .select('id')
      .single();
    expect(postError).toBeNull();

    const { data, error } = await author
      .from('favorites')
      .insert({ profile_id: testUserId, post_id: post!.id, created_at: FUTURE })
      .select('created_at')
      .single();
    expect(error).toBeNull();
    expectRecent(data!.created_at);
  });
});

import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const OWNER_EMAIL = 'e2e+api_functions@example.com';
const OWNER_USERNAME = 'e2e_api_functions';
const OTHER_EMAIL = 'e2e+api_functions_other@example.com';
const OTHER_USERNAME = 'e2e_api_functions_other';
const PASSWORD = 'password123';

let ownerId: string;
let anonymous: SupabaseClient;
let owner: SupabaseClient;
let other: SupabaseClient;

function newClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

async function signIn(email: string) {
  const client = newClient();
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  expect(error).toBeNull();
  return client;
}

test.beforeAll(async () => {
  ownerId = (await ensureTestUser({ email: OWNER_EMAIL, password: PASSWORD })).id;
  await ensureTestUser({ email: OTHER_EMAIL, password: PASSWORD });
});

test.beforeEach(async () => {
  await ensureTestUserProfile(OWNER_EMAIL, OWNER_USERNAME);
  await ensureTestUserProfile(OTHER_EMAIL, OTHER_USERNAME);
  await supabaseAdmin.from('posts').delete().eq('profile_id', ownerId);
  await supabaseAdmin.from('snippets').delete().eq('profile_id', ownerId);

  anonymous = newClient();
  owner = await signIn(OWNER_EMAIL);
  other = await signIn(OTHER_EMAIL);
});

test('Post tags follow the text of the post and cannot be set directly', async () => {
  const { data: post, error } = await owner
    .from('posts')
    .insert({
      profile_id: ownerId,
      title: 'E2E #first',
      expression: 't',
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })
    .select('id')
    .single();
  expect(error).toBeNull();

  const getTags = async () => {
    const { data } = await supabaseAdmin
      .from('post_tags')
      .select('tags(name)')
      .eq('post_id', post!.id);
    return data!.map((row: any) => row.tags.name);
  };
  expect(await getTags()).toEqual(['first']);

  for (const client of [anonymous, other, owner]) {
    const { error: rpcError } = await client.rpc('update_post_tags', {
      p_post_id: post!.id,
      p_description: '#other',
    });
    expect(rpcError?.code).toBe('42501');
  }
  expect(await getTags()).toEqual(['first']);

  const { error: updateError } = await owner
    .from('posts')
    .update({ title: 'E2E #second' })
    .eq('id', post!.id);
  expect(updateError).toBeNull();
  expect(await getTags()).toEqual(['second']);
});

test('Private snippets are only found by their owner', async () => {
  await supabaseAdmin.from('snippets').insert([
    { profile_id: ownerId, name: 'e2e_api_private', snippet: 'a=1', is_public: false },
    { profile_id: ownerId, name: 'e2e_api_public', snippet: 'b=1', is_public: true },
  ]);

  const search = async (client: SupabaseClient) => {
    const { data, error } = await client.rpc('search_snippets_ranked', {
      search_query: 'e2e_api_',
      current_user_id: ownerId,
    });
    expect(error).toBeNull();
    return data.map((row: { name: string }) => row.name).sort();
  };

  expect(await search(owner)).toEqual(['e2e_api_private', 'e2e_api_public']);
  expect(await search(other)).toEqual(['e2e_api_public']);
  expect(await search(anonymous)).toEqual(['e2e_api_public']);
});

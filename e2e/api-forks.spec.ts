import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const FORKER_EMAIL = 'e2e+api_forks@example.com';
const FORKER_USERNAME = 'e2e_api_forks_user';
const AUTHOR_EMAIL = 'e2e+api_forks_author@example.com';
const AUTHOR_USERNAME = 'e2e_api_forks_author';
const PASSWORD = 'password123';

let forkerId: string;
let authorId: string;
let forker: SupabaseClient;

function newPost(profileId: string) {
  return {
    profile_id: profileId,
    title: 'E2E API forks',
    expression: 't',
    is_draft: false,
    sample_rate: 8000,
    mode: 'uint8',
  };
}

async function createOriginal(fields: { license: string; is_draft?: boolean }) {
  const { data, error } = await supabaseAdmin
    .from('posts')
    .insert({ ...newPost(authorId), ...fields })
    .select('id')
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

function fork(
  originalId: string,
  fields: { id?: string; is_draft?: boolean; license?: string } = {},
) {
  return forker
    .from('posts')
    .insert({ ...newPost(forkerId), fork_of_post_id: originalId, is_fork: true, ...fields })
    .select('id, fork_of_post_id')
    .single();
}

test.beforeAll(async () => {
  forkerId = (await ensureTestUser({ email: FORKER_EMAIL, password: PASSWORD })).id;
  authorId = (await ensureTestUser({ email: AUTHOR_EMAIL, password: PASSWORD })).id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(FORKER_EMAIL, FORKER_USERNAME);
  await ensureTestUserProfile(AUTHOR_EMAIL, AUTHOR_USERNAME);
  await supabaseAdmin.from('posts').delete().in('profile_id', [forkerId, authorId]);
  await supabaseAdmin.from('blocked_users').delete().eq('blocker_id', forkerId);

  forker = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await forker.auth.signInWithPassword({
    email: FORKER_EMAIL,
    password: PASSWORD,
  });
  expect(error).toBeNull();
});

test.describe('Forks sent through the API', () => {
  test('are accepted when the license allows them', async () => {
    const originalId = await createOriginal({ license: 'cc-by' });

    const { data, error } = await fork(originalId);
    expect(error).toBeNull();
    expect(data!.fork_of_post_id).toBe(originalId);
  });

  test('are refused for an all rights reserved post, as a draft too', async () => {
    const originalId = await createOriginal({ license: 'all-rights-reserved' });

    for (const is_draft of [false, true]) {
      const { error } = await fork(originalId, { is_draft });
      expect(error?.message).toBe('This post is all rights reserved and cannot be forked.');
    }
  });

  test('are refused when the original is not visible or is the fork itself', async () => {
    const draftId = await createOriginal({ license: 'cc-by', is_draft: true });
    expect((await fork(draftId)).error?.message).toBe('The original post was not found.');

    const id = randomUUID();
    expect((await fork(id, { id })).error?.message).toBe('The original post was not found.');
  });

  test('keep the license of a Share-Alike post', async () => {
    const refusal =
      'This post is derived from a Share-Alike work and must keep its license (CC BY-SA).';
    const originalId = await createOriginal({ license: 'cc-by-sa' });

    // Without a license, the database would use its default value, CC BY
    expect((await fork(originalId)).error?.message).toBe(refusal);
    expect((await fork(originalId, { license: 'cc0' })).error?.message).toBe(refusal);

    const { data, error } = await fork(originalId, { license: 'cc-by-sa', is_draft: true });
    expect(error).toBeNull();

    const changeLicense = () =>
      forker.from('posts').update({ license: 'cc-by', is_draft: false }).eq('id', data!.id);
    expect((await changeLicense()).error?.message).toBe(refusal);

    // Hiding the original by blocking its author does not unlock the license
    const { error: blockError } = await supabaseAdmin
      .from('blocked_users')
      .insert({ blocker_id: forkerId, blocked_id: authorId });
    expect(blockError).toBeNull();
    expect((await changeLicense()).error?.message).toBe(refusal);
    await supabaseAdmin.from('blocked_users').delete().eq('blocker_id', forkerId);

    const { error: publishError } = await forker
      .from('posts')
      .update({ license: 'cc-by-sa', is_draft: false })
      .eq('id', data!.id);
    expect(publishError).toBeNull();
  });

  test('can change license before publication when the original allows it', async () => {
    const originalId = await createOriginal({ license: 'cc-by' });
    const { data } = await fork(originalId, { is_draft: true });

    const { error } = await forker
      .from('posts')
      .update({ license: 'cc0', is_draft: false })
      .eq('id', data!.id);
    expect(error).toBeNull();
  });

  test('keep their original post when they are edited', async () => {
    const reservedId = await createOriginal({ license: 'all-rights-reserved' });
    const originalId = await createOriginal({ license: 'cc-by' });
    const { data } = await fork(originalId);

    for (const fork_of_post_id of [reservedId, null]) {
      const { data: edited, error } = await forker
        .from('posts')
        .update({ title: 'Edited', fork_of_post_id, is_fork: false })
        .eq('id', data!.id)
        .select('title, fork_of_post_id, is_fork')
        .single();
      expect(error).toBeNull();
      expect(edited).toEqual({ title: 'Edited', fork_of_post_id: originalId, is_fork: true });
    }
  });

  test('lose the link when the original post is deleted', async () => {
    const originalId = await createOriginal({ license: 'cc-by' });
    const { data } = await fork(originalId);

    await supabaseAdmin.from('posts').delete().eq('id', originalId);

    const { data: orphan, error } = await supabaseAdmin
      .from('posts')
      .select('fork_of_post_id, is_fork')
      .eq('id', data!.id)
      .single();
    expect(error).toBeNull();
    expect(orphan).toEqual({ fork_of_post_id: null, is_fork: true });
  });
});

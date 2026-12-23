import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const PASSWORD = 'password123';
const AUTHOR_EMAIL = 'e2e+comment_edit_author@example.com';
const OTHER_EMAIL = 'e2e+comment_edit_other@example.com';

let authorId: string;
let otherId: string;
let postId: string;
let author: SupabaseClient;

test.beforeAll(async () => {
  authorId = (await ensureTestUser({ email: AUTHOR_EMAIL, password: PASSWORD })).id;
  otherId = (await ensureTestUser({ email: OTHER_EMAIL, password: PASSWORD })).id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(AUTHOR_EMAIL, 'e2e_comment_edit_author');
  await ensureTestUserProfile(OTHER_EMAIL, 'e2e_comment_edit_other');
  await supabaseAdmin.from('notifications').delete().eq('actor_id', authorId);
  await supabaseAdmin.from('posts').delete().eq('profile_id', authorId);

  const { data } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: authorId,
      title: 'E2E comment editing',
      expression: 't',
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })
    .select('id')
    .single();
  postId = data!.id;

  author = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await author.auth.signInWithPassword({
    email: AUTHOR_EMAIL,
    password: PASSWORD,
  });
  expect(error).toBeNull();
});

async function insertComment(fields: { author_id?: string; minutesAgo?: number } = {}) {
  const { data, error } = await supabaseAdmin
    .from('comments')
    .insert({
      post_id: postId,
      author_id: fields.author_id ?? authorId,
      content: 'Original',
      created_at: new Date(Date.now() - (fields.minutesAgo ?? 0) * 60 * 1000).toISOString(),
    })
    .select('id')
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function readComment(id: string) {
  const { data } = await supabaseAdmin
    .from('comments')
    .select('content, created_at, edited_at, deleted_at')
    .eq('id', id)
    .single();
  return data!;
}

async function editComment(id: string, content: string) {
  const { data, error } = await author.rpc('update_comment', {
    p_comment_id: id,
    p_content: content,
  });
  expect(error).toBeNull();
  return data;
}

test('a comment can be edited during 15 minutes', async () => {
  const recent = await insertComment({ minutesAgo: 14 });
  expect(await editComment(recent, 'Changed')).toMatchObject({ content: 'Changed' });
  expect(await readComment(recent)).toMatchObject({
    content: 'Changed',
    edited_at: expect.any(String),
  });

  const old = await insertComment({ minutesAgo: 16 });
  expect(await editComment(old, 'Changed')).toEqual({
    error: 'Comments can only be edited for 15 minutes',
  });
  expect(await readComment(old)).toMatchObject({ content: 'Original', edited_at: null });
});

test('saving the same text does not mark the comment as edited', async () => {
  const id = await insertComment();
  expect(await editComment(id, 'Original')).toMatchObject({ edited_at: null });
});

test('the comment of someone else cannot be edited, even by the author of the post', async () => {
  const id = await insertComment({ author_id: otherId });
  expect(await editComment(id, 'Changed')).toEqual({ error: 'Comment not found' });
  expect(await readComment(id)).toMatchObject({ content: 'Original', edited_at: null });
});

test('the limit cannot be bypassed by updating the table', async () => {
  const id = await insertComment({ minutesAgo: 16 });
  const before = await readComment(id);

  for (const change of [{ content: 'Changed' }, { created_at: new Date().toISOString() }]) {
    const { error } = await author.from('comments').update(change).eq('id', id);
    expect(error).not.toBeNull();
  }
  expect(await readComment(id)).toEqual(before);
});

test('only people added by the edit are notified', async () => {
  const id = await insertComment();
  await editComment(id, `Hello @[${otherId}]`);
  await editComment(id, `Hello again @[${otherId}] and me @[${authorId}]`);

  const { data } = await supabaseAdmin
    .from('notifications')
    .select('user_id, event_type, post_id')
    .eq('actor_id', authorId);
  expect(data).toEqual([{ user_id: otherId, event_type: 'comment_mention', post_id: postId }]);
});

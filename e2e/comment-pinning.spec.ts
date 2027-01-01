import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import {
  createCommentAsAdmin,
  ensureTestUser,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { signInAndInjectSession } from './utils/auth';

const PASSWORD = 'password123';
const OWNER_EMAIL = 'e2e+comment_pin_owner@example.com';
const OTHER_EMAIL = 'e2e+comment_pin_other@example.com';
const OWNER_USERNAME = 'e2e_comment_pin_owner';

let ownerId: string;
let otherId: string;
let postId: string;
let first: string;
let second: string;

test.beforeAll(async () => {
  ownerId = (await ensureTestUser({ email: OWNER_EMAIL, password: PASSWORD })).id;
  otherId = (await ensureTestUser({ email: OTHER_EMAIL, password: PASSWORD })).id;
});

test.beforeEach(async () => {
  await ensureTestUserProfile(OWNER_EMAIL, OWNER_USERNAME);
  await ensureTestUserProfile(OTHER_EMAIL, 'e2e_comment_pin_other');
  await supabaseAdmin.from('posts').delete().eq('profile_id', ownerId);

  const { data } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: ownerId,
      title: 'E2E comment pinning',
      expression: 't',
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })
    .select('id')
    .single();
  postId = data!.id;

  first = (await createCommentAsAdmin({ postId, authorId: otherId, content: 'First' })).id;
  second = (await createCommentAsAdmin({ postId, authorId: otherId, content: 'Second' })).id;
});

async function signInClient(email: string) {
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  expect(error).toBeNull();
  return client;
}

async function pinnedIds() {
  const { data } = await supabaseAdmin
    .from('comments')
    .select('id')
    .eq('post_id', postId)
    .is('deleted_at', null)
    .not('pinned_at', 'is', null);
  return data!.map((c) => c.id);
}

const contents = (page: Page) => page.locator('.comment-content');
const comment = (page: Page, text: string) => page.locator('.comment-item', { hasText: text });

test('the author of the post pins, replaces and unpins a comment', async ({ page }) => {
  await signInAndInjectSession(page, { email: OWNER_EMAIL, password: PASSWORD });
  await page.goto(`/post/${postId}`);
  await expect(contents(page)).toHaveText(['First', 'Second']);

  await comment(page, 'Second').getByRole('button', { name: 'Pin' }).click();
  await expect(contents(page)).toHaveText(['Second', 'First']);
  await expect(comment(page, 'Second')).toContainText(`Pinned by @${OWNER_USERNAME}`);

  await comment(page, 'First').getByRole('button', { name: 'Pin' }).click();
  await expect(contents(page)).toHaveText(['First', 'Second']);
  await expect(page.locator('.comment-pinned')).toHaveCount(1);
  expect(await pinnedIds()).toEqual([first]);

  await comment(page, 'First').getByRole('button', { name: 'Unpin' }).click();
  await expect(page.locator('.comment-pinned')).toHaveCount(0);
  expect(await pinnedIds()).toEqual([]);
});

test('visitors see the pinned comment first, without the button', async ({ page }) => {
  const owner = await signInClient(OWNER_EMAIL);
  await owner.rpc('set_comment_pinned', { p_comment_id: second, p_pinned: true });

  await signInAndInjectSession(page, { email: OTHER_EMAIL, password: PASSWORD });
  await page.goto(`/post/${postId}`);
  await expect(contents(page)).toHaveText(['Second', 'First']);
  await expect(comment(page, 'Second')).toContainText('Pinned by');
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: /pin/i })).toHaveCount(0);
});

test('only the author of the post can pin, and only through the function', async () => {
  const other = await signInClient(OTHER_EMAIL);
  const { data } = await other.rpc('set_comment_pinned', { p_comment_id: first, p_pinned: true });
  expect(data).toEqual({ error: 'Comment not found' });

  const owner = await signInClient(OWNER_EMAIL);
  for (const client of [other, owner]) {
    const { error } = await client
      .from('comments')
      .update({ pinned_at: new Date().toISOString() })
      .eq('id', first);
    expect(error).not.toBeNull();
  }
  expect(await pinnedIds()).toEqual([]);
});

test('deleting the pinned comment makes room for another one', async () => {
  const owner = await signInClient(OWNER_EMAIL);
  await owner.rpc('set_comment_pinned', { p_comment_id: first, p_pinned: true });
  const { error } = await owner
    .from('comments')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', first);
  expect(error).toBeNull();

  const { data } = await owner.rpc('set_comment_pinned', { p_comment_id: second, p_pinned: true });
  expect(data).toMatchObject({ id: second, pinned_at: expect.any(String) });
  expect(await pinnedIds()).toEqual([second]);
});

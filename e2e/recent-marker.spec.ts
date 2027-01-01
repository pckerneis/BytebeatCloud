import { test, expect, type Page } from '@playwright/test';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession } from './utils/auth';

const EMAIL = 'e2e+marker@example.com';
const PASSWORD = 'password123';
const HOUR = 60 * 60 * 1000;

let userId: string;

async function publish(title: string) {
  const { error } = await supabaseAdmin.from('posts').insert({
    profile_id: userId,
    title,
    expression: 't >> 3',
    is_draft: false,
    sample_rate: 8000,
    mode: 'uint8',
  });
  if (error) throw error;
}

/** The titles and the marker, from top to bottom */
const rows = (page: Page) => page.locator('.post-list .post-title, .post-list-marker');

test.beforeAll(async () => {
  const user = await ensureTestUser({ email: EMAIL, password: PASSWORD });
  userId = user.id;
});

test.beforeEach(async ({ page }) => {
  await clearProfilesTable();
  await supabaseAdmin.from('posts').delete().eq('profile_id', userId);
  await ensureTestUserProfile(EMAIL, 'e2e_marker_user');
  await clearSupabaseSession(page);
  await publish('Old post');
});

test('Recent marks where the posts of the last visit start', async ({ page }) => {
  const start = Date.now();
  await page.goto('/explore?tab=recent');
  await expect(rows(page)).toHaveText(['Old post']);

  await publish('New post');
  await page.clock.setFixedTime(start + HOUR);
  await page.reload();
  const marked = ['New post', '↑ New since your last visit', 'Old post'];
  await expect(rows(page)).toHaveText(marked);

  // Same visit: the marker stays in place
  await page.reload();
  await expect(rows(page)).toHaveText(marked);

  // Only in Recent
  await page.locator('.tab-button', { hasText: 'Feed' }).click();
  await expect(page.locator('.post-item')).toHaveCount(2);
  await expect(page.locator('.post-list-marker')).toHaveCount(0);

  await page.clock.setFixedTime(start + 2 * HOUR);
  await page.goto('/explore?tab=recent');
  await expect(rows(page)).toHaveText([
    'No new posts since your last visit',
    'New post',
    'Old post',
  ]);
});

test('a filtered list and a post opened from a link do not count as visits', async ({ page }) => {
  const start = Date.now();
  await page.goto('/explore?tab=recent');
  await expect(rows(page)).toHaveText(['Old post']);

  await publish('New post');
  const { data } = await supabaseAdmin.from('posts').select('id').eq('title', 'Old post').single();
  await page.clock.setFixedTime(start + HOUR);
  await page.goto(`/explore?tab=recent&post=${data!.id}`);
  await expect(page.locator('.post-item')).not.toHaveCount(0);
  await page.goto('/explore?tab=recent&category=none');
  await expect(page.locator('.post-item')).toHaveCount(2);

  await page.clock.setFixedTime(start + 2 * HOUR);
  await page.goto('/explore?tab=recent');
  await expect(rows(page)).toHaveText(['New post', '↑ New since your last visit', 'Old post']);
});

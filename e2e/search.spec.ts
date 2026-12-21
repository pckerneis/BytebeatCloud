import { test, expect } from '@playwright/test';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession } from './utils/auth';

const TEST_USER_EMAIL = 'e2e+search@example.com';
const TEST_USER_PASSWORD = 'password123';
const TEST_USERNAME = 'e2e_search_user';

let testUserId: string;

test.beforeAll(async () => {
  const user = await ensureTestUser({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  testUserId = user.id;
});

test.beforeEach(async ({ page }) => {
  await clearProfilesTable();
  await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);

  const post = { profile_id: testUserId, expression: 't', sample_rate: 8000, mode: 'uint8' };
  const { error } = await supabaseAdmin.from('posts').insert([
    { ...post, title: 'burhuhruu', description: '', is_draft: false },
    { ...post, title: 'burhuhruu draft', description: '', is_draft: true },
    { ...post, title: 'Quiet song', description: 'made with burbling noises', is_draft: false },
    { ...post, title: 'bur', description: '', is_draft: false },
    { ...post, title: 'Unrelated', description: '', is_draft: false },
  ]);
  expect(error).toBeNull();

  await clearSupabaseSession(page);
});

test('finds the beginning of words, whole words first', async ({ page }) => {
  await page.goto('/search?terms=bur');

  await expect(page.getByText('3 results for "bur"')).toBeVisible();
  await expect(page.locator('.post-title').first()).toHaveText('bur');
  await expect(page.getByText('burhuhruu', { exact: true })).toBeVisible();
  await expect(page.getByText('Quiet song')).toBeVisible();
  await expect(page.getByText('burhuhruu draft')).toHaveCount(0);
});

test('finds the middle of a word in titles', async ({ page }) => {
  await page.goto('/search?terms=huh');

  await expect(page.getByText('1 result for "huh"')).toBeVisible();
  await expect(page.locator('.post-title').first()).toHaveText('burhuhruu');
});

test('quoted terms only match whole words', async ({ page }) => {
  await page.goto(`/search?terms=${encodeURIComponent('"bur"')}`);

  await expect(page.getByText('1 result for')).toBeVisible();
  await expect(page.locator('.post-title').first()).toHaveText('bur');
});

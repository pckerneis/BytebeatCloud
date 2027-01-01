import { test, expect, type Page } from '@playwright/test';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession, signInAndInjectSession } from './utils/auth';

const EMAIL = 'e2e+lists@example.com';
const PASSWORD = 'password123';
const USERNAME = 'e2e_lists_user';

let userId: string;

test.beforeAll(async () => {
  const user = await ensureTestUser({ email: EMAIL, password: PASSWORD });
  userId = user.id;
});

test.beforeEach(async () => {
  await clearProfilesTable();
  await supabaseAdmin.from('posts').delete().eq('profile_id', userId);
  await ensureTestUserProfile(EMAIL, USERNAME);
  await supabaseAdmin.from('posts').insert(
    Array.from({ length: 30 }, (_, i) => ({
      profile_id: userId,
      title: `List Post ${i + 1}`,
      expression: `t >> ${i % 8}`,
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })),
  );
});

/** Requests for a list of posts, without those for a single post */
function recordListRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (request.method() === 'GET' && /\/posts_with_meta\?.*order=/.test(url)) urls.push(url);
  });
  return urls;
}

const scrollTop = (page: Page) => page.locator('main').evaluate((el) => el.scrollTop);

test('a signed-in visitor loads the posts of a profile once', async ({ page }) => {
  await signInAndInjectSession(page, { email: EMAIL, password: PASSWORD });
  const requests = recordListRequests(page);

  await page.goto(`/u/${USERNAME}`);
  await expect(page.locator('.post-item')).toHaveCount(20);
  await page.waitForTimeout(1000);

  expect(requests).toHaveLength(1);
});

test('going back to a list shows it as it was, without loading it again', async ({ page }) => {
  await clearSupabaseSession(page);
  await page.goto('/explore?tab=recent');
  await expect(page.locator('.post-item')).toHaveCount(20);
  await page.getByTestId('scroll-sentinel').scrollIntoViewIfNeeded();
  await expect(page.locator('.post-item')).toHaveCount(30);
  await page.locator('main').evaluate((el) => el.scrollTo(0, 1000));

  const requests = recordListRequests(page);
  await page.evaluate(() => (window as any).next.router.push('/terms'));
  await expect(page).toHaveURL(/\/terms$/);
  await expect.poll(() => scrollTop(page)).toBe(0);

  await page.goBack();
  await expect(page.locator('.post-item')).toHaveCount(30);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(500);
  expect(requests).toHaveLength(0);

  // A link opens the same list at the top
  await page.evaluate(() => (window as any).next.router.push('/terms'));
  await expect(page).toHaveURL(/\/terms$/);
  await page.evaluate(() => (window as any).next.router.push('/explore?tab=recent'));
  await expect(page.locator('.post-item')).toHaveCount(30);
  expect(await scrollTop(page)).toBe(0);
  expect(requests).toHaveLength(0);
});

test('a favorite still shows after coming back to the list', async ({ page }) => {
  await signInAndInjectSession(page, { email: EMAIL, password: PASSWORD });
  await page.goto('/explore?tab=recent');
  const favorite = page.locator('.post-item').first().locator('.favorite-button');
  await favorite.click();
  await expect(favorite).toHaveClass(/favorited/);
  await expect(favorite).not.toHaveClass(/pending/);

  await page.evaluate(() => (window as any).next.router.push('/terms'));
  await expect(page).toHaveURL(/\/terms$/);
  await page.goBack();
  await expect(favorite).toHaveClass(/favorited/);
  await expect(favorite).toContainText('1');
});

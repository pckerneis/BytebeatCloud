import { test, expect } from '@playwright/test';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession } from './utils/auth';

const EMAIL = 'e2e+longcode@example.com';
const USERNAME = 'e2e_long_code_user';
// The end is what tells the whole code from its beginning
const LONG_CODE = `${'t+'.repeat(1500)}12345`;

let userId: string;

test.beforeAll(async () => {
  const user = await ensureTestUser({ email: EMAIL, password: 'password123' });
  userId = user.id;
});

test.beforeEach(async ({ page }) => {
  await clearProfilesTable();
  await supabaseAdmin.from('posts').delete().eq('profile_id', userId);
  await ensureTestUserProfile(EMAIL, USERNAME);
  const { error } = await supabaseAdmin.from('posts').insert(
    [
      { title: 'Long post', expression: LONG_CODE },
      { title: 'Short post', expression: 't*3' },
    ].map((post) => ({
      ...post,
      profile_id: userId,
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })),
  );
  expect(error).toBeNull();
  await clearSupabaseSession(page);
});

for (const path of [
  '/explore?tab=feed',
  '/explore?tab=recent',
  '/explore?tab=random',
  `/u/${USERNAME}`,
]) {
  test(`${path} lists long code without its end, and plays it whole`, async ({ page }) => {
    const bodies: string[] = [];
    page.on('response', async (response) => {
      if (/posts_with_meta|_feed|random_posts/.test(response.url())) {
        bodies.push(await response.text().catch(() => ''));
      }
    });

    await page.goto(path);
    const post = page.locator('.post-item', { hasText: 'Long post' });
    await expect(post).toBeVisible();
    // Lists only show the code of the posts near the screen, and the two can come in any order
    const shortPost = page.locator('.post-item', { hasText: 'Short post' });
    await shortPost.scrollIntoViewIfNeeded();
    await expect(shortPost).toContainText('t*3');
    expect(bodies.join()).toContain('"expression_truncated":true');
    expect(bodies.join()).not.toContain('12345');

    await post.scrollIntoViewIfNeeded();
    const whole = page.waitForResponse(/\/posts\?select=expression&/);
    await post.locator('.post-expression-play-button').click();
    expect(await (await whole).text()).toContain('12345');
    await expect(page.locator('.transport-button.play')).toHaveClass(/playing/);
    await expect(page.locator('.played-post-name')).toContainText('Long post');
  });
}

test('copying long code from a list copies it whole', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`/u/${USERNAME}`);
  const post = page.locator('.post-item', { hasText: 'Long post' });
  await post.scrollIntoViewIfNeeded();
  await post.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(post.getByText('Copied to clipboard')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LONG_CODE);
});

test('tells when the code of a post cannot be loaded, then plays it', async ({ page }) => {
  await page.goto('/explore?tab=recent');
  await page.route(/\/posts\?select=expression&/, (route) => route.abort());
  const post = page.locator('.post-item', { hasText: 'Long post' });
  await post.scrollIntoViewIfNeeded();
  const play = post.locator('.post-expression-play-button');
  await play.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Unable to load' })).toBeVisible();

  await page.unroute(/\/posts\?select=expression&/);
  await play.click();
  await expect(page.locator('.transport-button.play')).toHaveClass(/playing/);
});

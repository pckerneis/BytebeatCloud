import { test, expect, type Page } from '@playwright/test';
import { signInAndInjectSession } from './utils/auth';
import {
  clearProfilesTable,
  ensureTestUser,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';

const EMAIL = 'e2e+featured@example.com';
// Same id as NEXT_PUBLIC_FEATURED_PLAYLIST_ID in playwright.config.ts
const PLAYLIST_ID = 'fea70000-0000-4000-8000-000000000001';

const featured = (page: Page) => page.getByRole('region', { name: 'Featured' });

async function createFeaturedPlaylist(
  posts: { title: string; expression?: string; is_draft?: boolean }[],
) {
  const { userId } = await ensureTestUserProfile(EMAIL, 'e2e_featured');
  const { error } = await supabaseAdmin
    .from('playlists')
    .insert({ id: PLAYLIST_ID, owner_id: userId, title: 'Featured' });
  expect(error).toBeNull();

  for (const [index, post] of posts.entries()) {
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: userId,
        expression: 't*5',
        mode: 'uint8',
        sample_rate: 8000,
        // Posts are drafts by default
        is_draft: false,
        ...post,
      })
      .select('id')
      .single();
    const { error: entryError } = await supabaseAdmin
      .from('playlist_entries')
      .insert({ playlist_id: PLAYLIST_ID, post_id: data!.id, position: index + 1 });
    expect(entryError).toBeNull();
  }
}

test.beforeAll(async () => {
  await ensureTestUser({ email: EMAIL, password: 'password123' });
});

test.beforeEach(async () => {
  await clearProfilesTable();
  await supabaseAdmin.from('playlists').delete().eq('id', PLAYLIST_ID);
});

test.afterAll(async () => {
  // The other specs expect trending posts on the home page
  await supabaseAdmin.from('playlists').delete().eq('id', PLAYLIST_ID);
});

test('home page shows the last entries of the featured playlist, newest first', async ({
  page,
}) => {
  await createFeaturedPlaylist([
    ...Array.from({ length: 7 }, (_, i) => ({ title: `Pick ${i + 1}` })),
    { title: 'Hidden draft', is_draft: true },
  ]);

  await page.goto('/');

  await expect(featured(page).locator('.featured-list .featured-title')).toHaveText([
    'Pick 7',
    'Pick 6',
    'Pick 5',
    'Pick 4',
    'Pick 3',
    'Pick 2',
  ]);
  await expect(featured(page).getByRole('article')).toContainText('Pick 7');
  await expect(page.getByRole('heading', { name: 'Trending posts' })).toHaveCount(0);
  await expect(
    featured(page).getByRole('link', { name: /see the whole selection/i }),
  ).toHaveAttribute('href', `/playlists/${PLAYLIST_ID}`);
});

test('featured posts can be played one by one or all together', async ({ page }) => {
  await createFeaturedPlaylist([
    { title: 'First pick' },
    { title: 'Second pick', expression: 't*7' },
  ]);
  await page.goto('/');

  // The large post is the last one played
  const selected = featured(page).getByRole('article');
  const list = featured(page).getByRole('list');
  await expect(selected).toContainText('Second pick');
  await expect(selected).toContainText('t*7');

  await list.getByRole('button', { name: 'Play First pick' }).click();
  await expect(page.locator('.played-post-name')).toContainText('First pick');
  await expect(selected).toContainText('First pick');
  await expect(selected).toContainText('t*5');

  await selected.getByRole('button', { name: 'Stop First pick' }).click();
  await expect(list.getByRole('button', { name: 'Play First pick' })).toBeVisible();
  await expect(selected).toContainText('First pick');

  await featured(page).getByRole('button', { name: 'Play all' }).click();
  await expect(list.getByRole('button', { name: 'Stop Second pick' })).toBeVisible();
  await expect(page.locator('.played-post-name')).toContainText('Second pick');
  await expect(selected).toContainText('Second pick');

  // Goes on to the next post
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('player-autoskip-enabled')))
    .toBe('true');
});

test('the large post can be favorited and links to its comments', async ({ page }) => {
  await createFeaturedPlaylist([{ title: 'First pick' }, { title: 'Second pick' }]);
  await signInAndInjectSession(page, { email: EMAIL, password: 'password123' });
  await page.goto('/');

  const selected = featured(page).getByRole('article');
  const favorite = selected.getByRole('button', { name: 'Favorite' });
  await expect(favorite).toContainText('0');
  await favorite.click();
  await expect(favorite).toHaveClass(/favorited/);
  await expect(favorite).toContainText('1');

  // Belongs to this post only, and is kept after a reload
  await featured(page).getByRole('button', { name: 'Play First pick' }).click();
  await expect(favorite).toContainText('0');
  await page.reload();
  await expect(selected).toContainText('Second pick');
  await expect(favorite).toHaveClass(/favorited/);
  await favorite.click();
  await expect(favorite).not.toHaveClass(/favorited/);
  await expect(favorite).toContainText('0');

  await selected.getByRole('link', { name: '0 comments' }).click();
  await expect(page).toHaveURL(/\/post\/[^/]+#comments$/);
});

test('favoriting needs an account', async ({ page }) => {
  await createFeaturedPlaylist([{ title: 'First pick' }]);
  await page.goto('/');
  await featured(page).getByRole('button', { name: 'Favorite' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('home page shows trending posts without a playlist', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Trending posts' })).toBeVisible();
  await expect(featured(page)).toHaveCount(0);
});

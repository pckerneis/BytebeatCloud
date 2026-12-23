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

const featured = (page: Page) => page.getByRole('group', { name: 'Featured' });
const listTitles = (page: Page) =>
  featured(page).locator('.playlist-player-list .playlist-player-title');

async function createFeaturedPlaylist(
  posts: { title: string; expression?: string; is_draft?: boolean }[],
) {
  const { userId } = await ensureTestUserProfile(EMAIL, 'e2e_featured');
  const { error } = await supabaseAdmin
    .from('playlists')
    // Visitors can read it, but it is not listed anywhere
    .insert({ id: PLAYLIST_ID, owner_id: userId, title: 'Featured', visibility: 'unlisted' });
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

test('home page shows 5 random posts of the featured playlist', async ({ page }) => {
  const picks = Array.from({ length: 12 }, (_, i) => `Pick ${i + 1}`);
  await createFeaturedPlaylist([
    ...picks.map((title) => ({ title })),
    { title: 'Hidden draft', is_draft: true },
  ]);

  await page.goto('/');

  await expect(listTitles(page)).toHaveCount(5);
  const drawn = await listTitles(page).allTextContents();
  expect(new Set(drawn).size).toBe(5);
  expect(picks).toEqual(expect.arrayContaining(drawn));
  await expect(featured(page).getByRole('article')).toContainText(drawn[0]);
  await expect(page.getByRole('heading', { name: 'Trending posts' })).toHaveCount(0);

  // Going back to the page shows the same posts
  await featured(page).getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/post\/[^/]+$/);
  await page.goBack();
  await expect(listTitles(page)).toHaveText(drawn);

  // A reload draws again, and may very rarely draw the same posts
  await expect(async () => {
    await page.reload();
    await expect(listTitles(page)).toHaveCount(5);
    expect(await listTitles(page).allTextContents()).not.toEqual(drawn);
  }).toPass();
});

test('the large post is the last one played', async ({ page }) => {
  await createFeaturedPlaylist([
    { title: 'Pick A', expression: 't*5' },
    { title: 'Pick B', expression: 't*7' },
  ]);
  const code: Record<string, string> = { 'Pick A': 't*5', 'Pick B': 't*7' };
  await page.goto('/');

  await expect(listTitles(page)).toHaveCount(2);
  const [first, second] = await listTitles(page).allTextContents();

  // The large post is the last one played
  const selected = featured(page).getByRole('article');
  const list = featured(page).getByRole('list');
  await expect(selected).toContainText(first);
  await expect(selected).toContainText(code[first]);

  await list.getByRole('button', { name: `Play ${second}` }).click();
  await expect(page.locator('.played-post-name')).toContainText(second);
  await expect(selected).toContainText(second);
  await expect(selected).toContainText(code[second]);

  await selected.getByRole('button', { name: `Stop ${second}` }).click();
  await expect(list.getByRole('button', { name: `Play ${second}` })).toBeVisible();
  await expect(selected).toContainText(second);

  // It also follows the player bar
  await list.getByRole('button', { name: `Play ${second}` }).click();
  await expect(list.getByRole('button', { name: `Stop ${second}` })).toBeVisible();
  await page.getByRole('button', { name: '«' }).click();
  await expect(selected).toContainText(first);
});

test('the large post can be favorited and links to its comments', async ({ page }) => {
  await createFeaturedPlaylist([{ title: 'Pick A' }, { title: 'Pick B' }]);
  await signInAndInjectSession(page, { email: EMAIL, password: 'password123' });
  await page.goto('/');

  const selected = featured(page).getByRole('article');
  const list = featured(page).getByRole('list');
  const favorite = selected.getByRole('button', { name: 'Favorite' });

  await list.getByRole('button', { name: 'Play Pick B' }).click();
  await expect(selected).toContainText('Pick B');
  await expect(favorite).toContainText('0');
  await favorite.click();
  await expect(favorite).toHaveClass(/favorited/);
  await expect(favorite).toContainText('1');

  // Belongs to this post only, and is kept after a reload
  await list.getByRole('button', { name: 'Play Pick A' }).click();
  await expect(selected).toContainText('Pick A');
  await expect(favorite).toContainText('0');
  await page.reload();
  await list.getByRole('button', { name: 'Play Pick B' }).click();
  await expect(selected).toContainText('Pick B');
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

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

test.describe('filters', () => {
  const FORKER_EMAIL = 'e2e+search-forker@example.com';
  const FORKER_USERNAME = 'e2e_search_forker';
  let originalId: string;

  test.beforeEach(async () => {
    const forker = await ensureTestUser({ email: FORKER_EMAIL, password: TEST_USER_PASSWORD });
    await ensureTestUserProfile(FORKER_EMAIL, FORKER_USERNAME);

    const { data: original } = await supabaseAdmin
      .from('posts')
      .select('id')
      .eq('title', 'burhuhruu')
      .single();
    originalId = original!.id;

    const fork = {
      profile_id: forker.id,
      expression: 't',
      sample_rate: 8000,
      mode: 'uint8',
      is_draft: false,
      is_fork: true,
    };
    const { data: first, error } = await supabaseAdmin
      .from('posts')
      .insert({
        ...fork,
        title: 'First remix',
        fork_of_post_id: originalId,
        published_at: '2024-05-31T12:00:00Z',
      })
      .select('id')
      .single();
    expect(error).toBeNull();
    const { error: secondError } = await supabaseAdmin
      .from('posts')
      .insert({ ...fork, title: 'Remix of the remix', fork_of_post_id: first!.id });
    expect(secondError).toBeNull();
  });

  test('opens the forks of a post from its page, forks of forks included', async ({ page }) => {
    await page.goto(`/post/${originalId}`);
    await page.getByRole('link', { name: 'See its 2 forks' }).click();

    await expect(page).toHaveURL(`/search?fork_of=${originalId}`);
    await expect(page.getByText('2 results')).toBeVisible();
    await expect(page.locator('.post-title')).toHaveText(['Remix of the remix', 'First remix']);
    await expect(
      page.getByRole('button', { name: `Remove filter Fork of: burhuhruu by @${TEST_USERNAME}` }),
    ).toBeVisible();

    await page.getByRole('button', { name: '← Back' }).click();
    await expect(page).toHaveURL(`/post/${originalId}`);
  });

  test('opens the forks of an author from their profile', async ({ page }) => {
    await page.goto(`/u/${TEST_USERNAME}`);
    await page.getByRole('link', { name: 'Forks of these posts' }).click();

    await expect(page.locator('.post-title')).toHaveText(['Remix of the remix', 'First remix']);
  });

  test('applies several filters at once, then removes and clears them', async ({ page }) => {
    await page.goto('/search');
    await page.getByRole('button', { name: 'Filters' }).click();

    await page.getByRole('combobox', { name: 'Authors' }).fill('search_fork');
    await page.getByRole('option', { name: `@${FORKER_USERNAME}` }).click();
    await page.getByLabel('Published', { exact: true }).selectOption('Custom dates…');
    await page.getByLabel('To', { exact: true }).fill('2024-06-01');
    // Nothing changes before the filters are applied
    await expect(page).toHaveURL('/search');

    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
    await expect(page.locator('.post-title')).toHaveText(['First remix']);
    await expect(page.getByRole('button', { name: 'Apply filters' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeVisible();

    await page.getByRole('button', { name: 'Remove filter … to 2024-06-01' }).click();
    await expect(page.getByText('2 results')).toBeVisible();

    await page.getByRole('button', { name: 'Filters (1)' }).click();
    await page.getByLabel('Type', { exact: true }).selectOption('Originals only');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('No posts match these filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL('/search');
  });

  test('searches the posts of several authors', async ({ page }) => {
    await page.goto('/search');
    await page.getByRole('button', { name: 'Filters' }).click();

    const authors = page.getByRole('combobox', { name: 'Authors' });
    await authors.fill('search_fork');
    await page.getByRole('option', { name: `@${FORKER_USERNAME}` }).click();
    await expect(page.getByRole('button', { name: `Remove @${FORKER_USERNAME}` })).toBeVisible();
    await authors.press('Backspace');
    await expect(page.getByRole('button', { name: `Remove @${FORKER_USERNAME}` })).toHaveCount(0);

    // Names can also be typed in full
    await authors.fill(`${FORKER_USERNAME},`);
    await expect(page.getByRole('button', { name: `Remove @${FORKER_USERNAME}` })).toBeVisible();
    await authors.fill(`@${TEST_USERNAME}`);
    await authors.press('Enter');

    await expect(page.getByText('6 results')).toBeVisible();
    await page.getByRole('button', { name: `Remove filter Author: @${TEST_USERNAME}` }).click();
    await expect(page.getByText('2 results')).toBeVisible();
  });

  test('searches the posts of several categories', async ({ page }) => {
    for (const [title, category] of [
      ['bur', 'track'],
      ['Quiet song', 'casual'],
    ]) {
      const { error } = await supabaseAdmin.from('posts').update({ category }).eq('title', title);
      expect(error).toBeNull();
    }
    await page.goto('/search?terms=bur');

    await page.getByRole('button', { name: 'Filters' }).click();
    const group = page.getByRole('group', { name: 'Category' });
    await group.getByRole('button', { name: 'Track' }).click();
    await group.getByRole('button', { name: 'Casual' }).click();
    await page.getByRole('button', { name: 'Apply filters' }).click();

    await expect(page).toHaveURL(/category=track(,|%2C)casual/);
    await expect(page.getByText('2 results for "bur"')).toBeVisible();

    await page.getByRole('button', { name: 'Remove filter Track' }).click();
    await expect(page.getByText('1 result for "bur"')).toBeVisible();
    await expect(page.locator('.post-title').first()).toHaveText('Quiet song');
  });

  test('searches the posts of several modes, and from the mode of a post', async ({ page }) => {
    for (const [title, mode] of [
      ['bur', 'c'],
      ['Quiet song', 'float'],
    ]) {
      const { error } = await supabaseAdmin.from('posts').update({ mode }).eq('title', title);
      expect(error).toBeNull();
    }
    await page.goto('/search?terms=bur');

    await page.getByRole('button', { name: 'Filters' }).click();
    const group = page.getByRole('group', { name: 'Mode' });
    await group.getByRole('button', { name: 'float' }).click();
    await group.getByRole('button', { name: 'C', exact: true }).click();
    await page.getByRole('button', { name: 'Apply filters' }).click();

    await expect(page).toHaveURL(/mode=float(,|%2C)c/);
    await expect(page.getByText('2 results for "bur"')).toBeVisible();

    await page.getByRole('button', { name: 'Remove filter Mode: float' }).click();
    await expect(page.getByText('1 result for "bur"')).toBeVisible();
    await expect(page.locator('.post-title').first()).toHaveText('bur');

    // Every post in C, whatever its title
    await page.locator('.post-item').getByRole('link', { name: 'C', exact: true }).click();
    await expect(page).toHaveURL(/\/search\?mode=c$/);
    await expect(page.getByText('1 result', { exact: true })).toBeVisible();
  });

  test('tells when an author does not exist', async ({ page }) => {
    await page.goto('/search?by=nobody_here');
    await expect(page.getByText('No user named @nobody_here.')).toBeVisible();

    await page.goto(`/search?by=nobody_here,${FORKER_USERNAME}`);
    await expect(page.getByText('No user named @nobody_here.')).toBeVisible();
    await expect(page.getByText('2 results')).toBeVisible();
  });

  test('picks a post in the "Fork of" field', async ({ page }) => {
    await page.goto('/search');
    await page.getByRole('button', { name: 'Filters' }).click();

    const forkOf = page.getByRole('combobox', { name: 'Fork of' });
    await forkOf.fill('something else');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('Pick a post from the list')).toBeVisible();
    await expect(page).toHaveURL('/search');

    await forkOf.fill('burhuh');
    await page.getByRole('option', { name: `burhuhruu by @${TEST_USERNAME}` }).click();
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(`/search?fork_of=${originalId}`);
    await expect(page.locator('.post-title')).toHaveCount(2);
  });

  test('tells apart posts with the same title and author', async ({ page }) => {
    const { data: original } = await supabaseAdmin
      .from('posts')
      .select('profile_id')
      .eq('id', originalId)
      .single();
    const { data: homonym, error } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: original!.profile_id,
        title: 'burhuhruu',
        expression: 't*3',
        sample_rate: 8000,
        mode: 'uint8',
        is_draft: false,
        published_at: '2023-03-15T12:00:00Z',
      })
      .select('id')
      .single();
    expect(error).toBeNull();

    await page.goto('/search');
    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByRole('combobox', { name: 'Fork of' }).fill('burhuh');
    const options = page.getByRole('option', { name: `burhuhruu by @${TEST_USERNAME}` });
    await expect(options).toHaveCount(2);
    await options.filter({ hasText: 't*3' }).click();
    await page.getByRole('button', { name: 'Apply filters' }).click();

    await expect(page).toHaveURL(`/search?fork_of=${homonym!.id}`);
    await expect(
      page.getByText(`Fork of: burhuhruu by @${TEST_USERNAME} (Mar 15, 2023)`),
    ).toBeVisible();
  });

  test('opens filtered results from the Explore page', async ({ page }) => {
    await page.goto('/explore');
    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByLabel('Type', { exact: true }).selectOption('Forks only');
    await page.getByRole('button', { name: 'Apply filters' }).click();

    await expect(page).toHaveURL('/search?type=fork');
    await expect(page.locator('.post-title')).toHaveText(['Remix of the remix', 'First remix']);
    await page.getByRole('button', { name: '← Back' }).click();
    await expect(page).toHaveURL('/explore');
  });
});

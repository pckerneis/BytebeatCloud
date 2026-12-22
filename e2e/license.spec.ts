import { test, expect } from '@playwright/test';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession, signInAndInjectSession } from './utils/auth';

const TEST_USER_EMAIL = 'e2e+license@example.com';
const TEST_USER_PASSWORD = 'password123';
const TEST_USERNAME = 'e2e_license_user';

const OTHER_USER_EMAIL = 'e2e+license_other@example.com';
const OTHER_USER_PASSWORD = 'password123';
const OTHER_USERNAME = 'e2e_license_other';

let testUserId: string;
let otherUserId: string;

// Helper to type into CodeMirror editor
async function typeInExpressionEditor(page: import('@playwright/test').Page, text: string) {
  const editor = page.locator('.expression-input .cm-content');
  await editor.click();
  await page.keyboard.type(text);
}

test.beforeAll(async () => {
  const user = await ensureTestUser({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  testUserId = user.id;

  const otherUser = await ensureTestUser({
    email: OTHER_USER_EMAIL,
    password: OTHER_USER_PASSWORD,
  });
  otherUserId = otherUser.id;
});

test.beforeEach(async () => {
  await clearProfilesTable();

  // Clean up test posts
  await supabaseAdmin.from('posts').delete().eq('profile_id', testUserId);
  await supabaseAdmin.from('posts').delete().eq('profile_id', otherUserId);
});

test.describe('License selection - Create page', () => {
  test.beforeEach(async ({ page }) => {
    await signInAndInjectSession(page, {
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD,
    });
    await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
  });

  test('all licenses are offered, CC BY by default', async ({ page }) => {
    await page.goto('/create');

    const licenseSelect = page.getByLabel('License', { exact: true });
    await expect(licenseSelect).toHaveValue('cc-by');
    await expect(licenseSelect.getByRole('option')).toHaveText([
      'All rights reserved',
      'Free to remix / Reuse (CC BY)',
      'Public domain (CC0)',
      'Share alike (CC BY-SA)',
    ]);
  });

  test('selecting a license shows what it allows', async ({ page }) => {
    await page.goto('/create');

    const licenseSelect = page.getByLabel('License', { exact: true });
    await expect(page.getByText('Others can remix and share with credit to you.')).toBeVisible();

    await licenseSelect.selectOption('all-rights-reserved');
    await expect(
      page.getByText('Others cannot reuse or remix without your permission.'),
    ).toBeVisible();

    await licenseSelect.selectOption('cc0');
    await expect(page.getByText('No restrictions. Anyone can use for any purpose.')).toBeVisible();

    await licenseSelect.selectOption('cc-by-sa');
    await expect(
      page.getByText('Others can remix with credit, but must use the same license.'),
    ).toBeVisible();
  });

  test('selected license is saved with published post', async ({ page }) => {
    await page.goto('/create');

    // Fill in expression
    await typeInExpressionEditor(page, 't * 7');

    // Select "All rights reserved" license
    await page.getByLabel('License', { exact: true }).selectOption('all-rights-reserved');

    // Publish
    await page.getByRole('button', { name: 'Publish' }).click();
    await page.waitForURL(/\/post\//);

    // Verify license affects UI: "All rights reserved" posts cannot be forked
    // Fork link should be disabled
    await clearSupabaseSession(page);
    await page.reload();
    await expect(page.locator('.edit-link.disabled')).toContainText('Fork');
  });
});

test.describe('License selection - Fork page', () => {
  let originalPostId: string;

  test.beforeEach(async ({ page }) => {
    await ensureTestUserProfile(OTHER_USER_EMAIL, OTHER_USERNAME);

    // Create original post with CC BY-SA license
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: otherUserId,
        title: 'Original CC BY-SA Post',
        expression: 't >> 3',
        is_draft: false,
        sample_rate: 8000,
        mode: 'uint8',
        license: 'cc-by-sa',
      })
      .select('id')
      .single();

    originalPostId = data!.id;

    await signInAndInjectSession(page, {
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD,
    });
    await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
  });

  test('forking CC BY-SA post locks license to CC BY-SA', async ({ page }) => {
    await page.goto(`/fork/${originalPostId}`);

    await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 10000 });

    // License should be locked with explanation
    await expect(page.getByText('This post is derived from a Share-Alike work')).toBeVisible();
    await expect(page.getByText('Share alike (CC BY-SA)')).toBeVisible();

    // The license is locked, so there is nothing to select
    await expect(page.getByLabel('License', { exact: true })).toHaveCount(0);
  });

  test('forked CC BY-SA post inherits license', async ({ page }) => {
    await page.goto(`/fork/${originalPostId}`);

    await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 10000 });

    // Publish the fork
    await page.getByRole('button', { name: 'Publish' }).click();
    await page.waitForURL(/\/post\//);

    // Verify license is inherited: forking this post should also show locked license hint
    // Navigate to fork page of the newly created post
    const postUrl = page.url();
    const postId = postUrl.split('/post/')[1];
    await page.goto(`/fork/${postId}`);
    await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 10000 });
    await expect(page.getByText('This post is derived from a Share-Alike work')).toBeVisible();
  });
});

test.describe('License selection - Fork non-ShareAlike post', () => {
  let originalPostId: string;

  test.beforeEach(async ({ page }) => {
    await ensureTestUserProfile(OTHER_USER_EMAIL, OTHER_USERNAME);

    // Create original post with CC BY license (not ShareAlike)
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: otherUserId,
        title: 'Original CC BY Post',
        expression: 't * 2',
        is_draft: false,
        sample_rate: 8000,
        mode: 'uint8',
        license: 'cc-by',
      })
      .select('id')
      .single();

    originalPostId = data!.id;

    await signInAndInjectSession(page, {
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD,
    });
    await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
  });

  test('forking CC BY post allows license selection', async ({ page }) => {
    await page.goto(`/fork/${originalPostId}`);

    await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 10000 });

    // License should NOT be locked
    await expect(page.getByText('License inherited from original post')).toHaveCount(0);

    await expect(page.getByLabel('License', { exact: true })).toBeEnabled();
  });

  test('can change license when forking CC BY post', async ({ page }) => {
    await page.goto(`/fork/${originalPostId}`);

    await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 10000 });

    // Change license to "All rights reserved"
    await page.getByLabel('License', { exact: true }).selectOption('all-rights-reserved');

    // Publish
    await page.getByRole('button', { name: 'Publish' }).click();
    await page.waitForURL(/\/post\//);

    await clearSupabaseSession(page);
    await page.reload();

    // Verify license is "All rights reserved": Fork link should be disabled
    await expect(page.locator('.edit-link.disabled')).toContainText('Fork');
  });
});

test.describe('License behavior on post detail', () => {
  test.beforeEach(async ({ page }) => {
    await signInAndInjectSession(page, {
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD,
    });
    await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
  });

  test('All Rights Reserved post disables fork button', async ({ page }) => {
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: testUserId,
        title: 'ARR Post',
        expression: 't',
        is_draft: false,
        license: 'all-rights-reserved',
        mode: 'uint8',
      })
      .select('id')
      .single();

    // Sign out so we see the Fork button (not Edit)
    await clearSupabaseSession(page);
    await page.goto(`/post/${data!.id}`);

    // Fork link should be disabled for all-rights-reserved
    await expect(page.locator('.edit-link.disabled')).toContainText('Fork');
  });

  test('CC BY post enables fork button', async ({ page }) => {
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: testUserId,
        title: 'CC BY Post',
        expression: 't',
        is_draft: false,
        license: 'cc-by',
        mode: 'uint8',
      })
      .select('id')
      .single();

    // Sign out so we see the Fork button (not Edit)
    await clearSupabaseSession(page);
    await page.goto(`/post/${data!.id}`);

    // Fork link should be enabled (not disabled)
    const forkLink = page.locator('a.edit-link').filter({ hasText: 'Fork' });
    await expect(forkLink).toBeVisible();
    await expect(page.locator('.edit-link.disabled')).toHaveCount(0);
  });

  test('CC0 post enables fork button', async ({ page }) => {
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: testUserId,
        title: 'CC0 Post',
        expression: 't',
        is_draft: false,
        license: 'cc0',
        mode: 'uint8',
      })
      .select('id')
      .single();

    // Sign out so we see the Fork button (not Edit)
    await clearSupabaseSession(page);
    await page.goto(`/post/${data!.id}`);

    // Fork link should be enabled
    const forkLink = page.locator('a.edit-link').filter({ hasText: 'Fork' });
    await expect(forkLink).toBeVisible();
    await expect(page.locator('.edit-link.disabled')).toHaveCount(0);
  });

  test('CC BY-SA post enables fork button', async ({ page }) => {
    const { data } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: testUserId,
        title: 'CC BY-SA Post',
        expression: 't',
        is_draft: false,
        license: 'cc-by-sa',
        mode: 'uint8',
      })
      .select('id')
      .single();

    // Sign out so we see the Fork button (not Edit)
    await clearSupabaseSession(page);
    await page.goto(`/post/${data!.id}`);

    // Fork link should be enabled
    const forkLink = page.locator('a.edit-link').filter({ hasText: 'Fork' });
    await expect(forkLink).toBeVisible();
    await expect(page.locator('.edit-link.disabled')).toHaveCount(0);
  });
});

test.describe('License - unauthenticated', () => {
  test.beforeEach(async ({ page }) => {
    await clearSupabaseSession(page);
  });

  test('license field is not shown when not logged in', async ({ page }) => {
    await page.goto('/create');

    // Wait for the editor, so the check below does not pass on an empty page
    await expect(page.getByPlaceholder('Name your bytebeat expression')).toBeVisible();

    // The license should not be visible for unauthenticated users
    // since they can't publish anyway
    await expect(page.getByLabel('License', { exact: true })).toHaveCount(0);
  });
});

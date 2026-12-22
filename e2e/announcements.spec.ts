import { test, expect } from '@playwright/test';
import {
  clearProfilesTable,
  ensureTestUser,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession, signInAndInjectSession } from './utils/auth';

const EMAIL = 'e2e+announcements@example.com';
const PASSWORD = 'password123';
const HOUR = 3600 * 1000;

async function clearAnnouncements() {
  await supabaseAdmin.from('announcements').delete().not('id', 'is', null);
}

test.beforeEach(async () => {
  await clearProfilesTable();
  await clearAnnouncements();
  await ensureTestUser({ email: EMAIL, password: PASSWORD });
  await ensureTestUserProfile(EMAIL, 'e2e_announcements');
});

// The banner would otherwise appear in the other tests
test.afterAll(clearAnnouncements);

async function publish(message: string, startsIn = -HOUR, endsIn = HOUR) {
  const { error } = await supabaseAdmin.from('announcements').insert({
    message,
    starts_at: new Date(Date.now() + startsIn).toISOString(),
    ends_at: new Date(Date.now() + endsIn).toISOString(),
  });
  expect(error).toBeNull();
}

test('a signed-in user follows the link, then dismisses the announcement for good', async ({
  page,
  browser,
}) => {
  await publish('Something new! [Read the rules](/about-weekly#voting)');
  await signInAndInjectSession(page, { email: EMAIL, password: PASSWORD });
  await page.goto('/');

  const banner = page.getByRole('region', { name: 'Announcement' });
  await expect(banner).toContainText('Something new! Read the rules');
  await banner.getByRole('link', { name: 'Read the rules' }).click();
  await expect(page).toHaveURL(/\/about-weekly#voting$/);
  await expect(page.locator('#voting')).toBeInViewport();

  const saved = page.waitForResponse((res) => res.url().includes('/announcement_dismissals'));
  await banner.getByRole('button', { name: 'Dismiss announcement' }).click();
  await expect(banner).toHaveCount(0);
  expect((await saved).ok()).toBe(true);

  // Another device
  const context = await browser.newContext();
  const otherPage = await context.newPage();
  await signInAndInjectSession(otherPage, { email: EMAIL, password: PASSWORD });
  const loaded = otherPage.waitForResponse((res) => res.url().includes('/get_my_announcement'));
  await otherPage.goto('/');
  expect(await (await loaded).json()).toEqual([]);
  await expect(otherPage.getByRole('region', { name: 'Announcement' })).toHaveCount(0);
  await context.close();
});

test('upcoming and past announcements are not shown', async ({ page }) => {
  await publish('Upcoming', HOUR, 2 * HOUR);
  await publish('Past', -2 * HOUR, -HOUR);
  await signInAndInjectSession(page, { email: EMAIL, password: PASSWORD });
  const loaded = page.waitForResponse((res) => res.url().includes('/get_my_announcement'));
  await page.goto('/');
  expect(await (await loaded).json()).toEqual([]);
});

test('signed-out visitors do not see announcements', async ({ page }) => {
  await publish('Members only');
  await clearSupabaseSession(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Login' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Announcement' })).toHaveCount(0);
});

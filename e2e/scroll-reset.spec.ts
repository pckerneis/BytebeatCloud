import { test, expect } from '@playwright/test';
import { clearSupabaseSession } from './utils/auth';

test.describe('Scroll position on navigation', () => {
  test.beforeEach(async ({ page }) => {
    await clearSupabaseSession(page);
  });

  test('a new page opens at the top, even when the previous one was scrolled', async ({ page }) => {
    // A small window, so that both pages are long enough to scroll.
    await page.setViewportSize({ width: 1000, height: 500 });
    await page.goto('/what-is-bytebeat');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Pages scroll inside <main>, not the window.
    const main = page.locator('main');
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    // Client-side navigation, as a <Link> does. No page links to a long enough one.
    await page.evaluate(() => (window as any).next.router.push('/terms'));
    await expect(page).toHaveURL(/\/terms$/);
    await expect
      .poll(() => main.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeGreaterThan(0);
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(0);
  });
});

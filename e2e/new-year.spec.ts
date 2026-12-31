import { test, expect } from '@playwright/test';

test.describe('New Year title', () => {
  test('coloring the whole title starts fireworks, which can be stopped and restarted', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 31, 20));
    await page.goto('/terms');

    const title = page.locator('.app-title a');
    const lit = page.locator('.app-title-text .lit');
    const fireworks = page.locator('canvas.fireworks');
    await expect(lit).toHaveText(['B']);

    // The title still leads to the home page.
    await title.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(lit).toHaveText(['B', 'y']);

    for (let i = 0; i < 10; i++) await title.click();
    await expect(lit).toHaveCount(12);
    await expect(fireworks).toHaveCount(0);
    await title.click();
    await expect(fireworks).toBeVisible();

    await page.getByRole('button', { name: 'Stop the fireworks' }).click();
    await expect(fireworks).toHaveCount(0);

    // The title stays colored after a reload.
    await page.reload();
    await page.getByRole('button', { name: 'Start the fireworks' }).click();
    await expect(fireworks).toBeVisible();
  });

  test('the title is a plain link the rest of the year', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2027, 0, 5, 12));
    await page.goto('/terms');
    await expect(page.locator('.app-title')).toHaveText('BytebeatCloud');
    await expect(page.locator('.app-title-letter')).toHaveCount(0);
  });
});

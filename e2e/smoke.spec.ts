import { test, expect } from '@playwright/test';

test('home page loads', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/BytebeatCloud/i);
});

test('theme button shows the saved theme after loading the page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ui-theme', 'dark-graphite'));
  await page.goto('/');

  await expect(page.locator('body')).toHaveClass(/theme-dark-graphite/);
  await expect(page.locator('.theme-toggle-button')).toHaveText('dark graphite');
});

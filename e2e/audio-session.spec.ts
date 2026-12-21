import { test, expect } from '@playwright/test';
import { clearAndTypeInExpressionEditor } from './utils/editor-helpers';

test('the page is declared as a media player only once playback starts', async ({ page }) => {
  // Chromium does not have the Audio Session API
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
  });
  const sessionType = () => page.evaluate(() => (navigator as any).audioSession.type);

  await page.goto('/create');
  // Interacting with the page warms up the audio engine, which must not pause other apps' music
  await clearAndTypeInExpressionEditor(page, 't');
  expect(await sessionType()).toBe('auto');

  await page.getByRole('button', { name: '▶' }).first().click();
  await expect(page.getByRole('button', { name: '❚❚' }).first()).toBeVisible();
  expect(await sessionType()).toBe('playback');
});

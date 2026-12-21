import { test, expect, type Page } from '@playwright/test';
import { clearAndTypeInExpressionEditor } from './utils/editor-helpers';

// Playwright cannot intercept the worklet's request, so its loading is made to fail in the page
async function breakAudioLoading(page: Page) {
  await page.addInitScript(() => {
    const addModule = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = () => Promise.reject(new Error('Network failure'));
    (window as any).restoreAudioLoading = () => {
      AudioWorklet.prototype.addModule = addModule;
    };
  });
}

const playButton = (page: Page) => page.getByRole('button', { name: '▶' }).first();
const pauseButton = (page: Page) => page.getByRole('button', { name: '❚❚' }).first();
const audioError = (page: Page) => page.getByRole('alert').filter({ hasText: 'Audio could not' });

for (const path of ['/create', '/create/focus']) {
  test(`playback can be retried after the audio engine fails to load on ${path}`, async ({
    page,
  }) => {
    await breakAudioLoading(page);
    await page.goto(path);
    await clearAndTypeInExpressionEditor(page, 't');

    await playButton(page).click();
    await expect(audioError(page)).toBeVisible();

    // A second failure must be reported too, not silently ignored
    await audioError(page).getByRole('button', { name: 'Dismiss' }).click();
    await expect(audioError(page)).toHaveCount(0);
    await playButton(page).click();
    await expect(audioError(page)).toBeVisible();

    await page.evaluate(() => (window as any).restoreAudioLoading());
    await playButton(page).click();
    await expect(pauseButton(page)).toBeVisible();
    await expect(audioError(page)).toHaveCount(0);
  });
}

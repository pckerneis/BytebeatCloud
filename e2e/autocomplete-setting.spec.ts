import { test, expect, devices, type Page } from '@playwright/test';
import { clearAndTypeInExpressionEditor } from './utils/editor-helpers';

const suggestions = (page: Page) => page.locator('.cm-tooltip-autocomplete');
const settingsButton = (page: Page) => page.getByRole('button', { name: 'Editor settings' });

async function chooseAutocomplete(page: Page, option: string) {
  await settingsButton(page).click();
  await page.getByRole('radio', { name: option }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('radio')).toHaveCount(0);
}

test('suggestions open with Ctrl+Space only by default', async ({ page }) => {
  await page.goto('/create');
  await settingsButton(page).click();
  await expect(page.getByRole('radio')).toHaveCount(3);
  await expect(page.getByRole('radio', { name: 'With Ctrl+Space only' })).toBeChecked();

  await clearAndTypeInExpressionEditor(page, 't*si');
  // Longer than the delay before suggestions open while typing
  await page.waitForTimeout(500);
  await expect(suggestions(page)).toHaveCount(0);

  await page.keyboard.press('Control+Space');
  await expect(suggestions(page)).toBeVisible();
});

test('suggestions can open while typing, also in focus mode and after a reload', async ({
  page,
}) => {
  await page.goto('/create');
  await chooseAutocomplete(page, 'While typing');
  await clearAndTypeInExpressionEditor(page, 't*si');
  await expect(suggestions(page)).toBeVisible();

  await page.goto('/create/focus');
  await clearAndTypeInExpressionEditor(page, 't*co');
  await expect(suggestions(page)).toBeVisible();
  await settingsButton(page).click();
  await expect(page.getByRole('radio', { name: 'While typing' })).toBeChecked();
});

test('Enter adds a line when the suggestion is already typed in full', async ({ page }) => {
  await page.goto('/create/focus');
  await chooseAutocomplete(page, 'While typing');
  await clearAndTypeInExpressionEditor(page, 't*t');
  await expect(suggestions(page)).toBeVisible();
  // CodeMirror ignores Enter just after the suggestions open
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-line')).toHaveCount(2);

  await page.keyboard.type('+flo');
  await expect(suggestions(page)).toBeVisible();
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-line')).toHaveText(['t*t', '+floor']);
});

test('suggestions can be turned off', async ({ page }) => {
  await page.goto('/create');
  await chooseAutocomplete(page, 'Off');
  await clearAndTypeInExpressionEditor(page, 't*si');
  await page.keyboard.press('Control+Space');
  await page.waitForTimeout(500);
  await expect(suggestions(page)).toHaveCount(0);
});

for (const { device, options } of [
  { device: 'Pixel 5', options: ['While typing', 'Off'] },
  { device: 'Galaxy Tab S4', options: ['While typing', 'With Ctrl+Space only', 'Off'] },
]) {
  test(`offers ${options.length} choices on ${device}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...devices[device], baseURL });
    const page = await context.newPage();
    await page.goto('/create');
    await settingsButton(page).tap();
    await expect(page.locator('.editor-settings-panel label')).toHaveText(options);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
    await context.close();
  });
}

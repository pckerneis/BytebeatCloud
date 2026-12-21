import { expect } from '@playwright/test';
import { Page } from '@playwright/test';

// The URL tells which editor to expect. Counting elements instead would race with rendering:
// CodeMirror loads lazily, and the previous page stays visible for a moment after a navigation.
function isFocusMode(page: Page): boolean {
  return new URL(page.url()).pathname.endsWith('/focus');
}

// Helper to clear and type in CodeMirror editor
export async function clearAndTypeInExpressionEditor(page: Page, text: string) {
  const editor = isFocusMode(page)
    ? page.locator('.root', { has: page.locator('.focus-header') }).locator('.cm-content')
    : page.locator('.expression-input .cm-content');

  await editor.click();
  // Select all and delete
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(text);
}

// Helper to set title on both normal and focus pages
export async function setTitle(page: Page, title: string) {
  if (isFocusMode(page)) {
    // Focus mode: click to edit pattern
    await page.locator('.focus-title-display').click();
    const titleInput = page.locator('.focus-title-input');
    await titleInput.clear();
    await titleInput.fill(title);
    await titleInput.press('Enter');
  } else {
    // Normal mode: direct input field
    const titleField = page.getByPlaceholder('Name your bytebeat expression');
    await titleField.clear();
    await titleField.fill(title);
  }
}

// Helper to check title on both normal and focus pages. Retries, because drafts load after render.
export async function expectTitleEquals(page: Page, expected: string, timeout = 10000) {
  if (isFocusMode(page)) {
    await expect(page.locator('.focus-title-display')).toHaveText(expected, { timeout });
  } else {
    await expect(page.getByPlaceholder('Name your bytebeat expression')).toHaveValue(expected, {
      timeout,
    });
  }
}

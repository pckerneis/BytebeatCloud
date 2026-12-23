import { test, expect, type Page } from '@playwright/test';
import { clearAndTypeInExpressionEditor } from './utils/editor-helpers';

// Height covered by the line, as a share of the canvas: almost 0 for a flat line
const lineHeight = (page: Page) =>
  page.locator('.focus-waveform canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
    const rows = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      // The top left pixel is background
      if ([0, 1, 2].some((c) => Math.abs(data[i + c] - data[c]) > 30)) {
        rows.add(Math.floor(i / 4 / width));
      }
    }
    return rows.size ? (Math.max(...rows) - Math.min(...rows) + 1) / height : 0;
  });

test('focus mode shows the waveform while playing', async ({ page }) => {
  await page.goto('/create/focus');
  await clearAndTypeInExpressionEditor(page, 't');
  await expect.poll(() => lineHeight(page)).toBeGreaterThan(0);
  expect(await lineHeight(page)).toBeLessThan(0.2);

  await page.getByRole('button', { name: '▶' }).click();
  await expect.poll(() => lineHeight(page)).toBeGreaterThan(0.4);

  await page.getByRole('button', { name: '❚❚' }).click();
  await expect.poll(() => lineHeight(page)).toBeLessThan(0.2);
});

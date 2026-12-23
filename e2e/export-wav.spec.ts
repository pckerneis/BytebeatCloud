import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const AUTHOR_EMAIL = 'e2e+export_wav@example.com';
const AUTHOR_USERNAME = 'e2e_export_wav';

async function createPost(expression: string) {
  const { id } = await ensureTestUser({ email: AUTHOR_EMAIL, password: 'password123' });
  await ensureTestUserProfile(AUTHOR_EMAIL, AUTHOR_USERNAME);
  const { data, error } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: id,
      title: 'E2E export',
      expression,
      is_draft: false,
      sample_rate: 8000,
      mode: 'uint8',
    })
    .select('id')
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

test('A post is exported to a WAV file', async ({ page }) => {
  await page.goto(`/post/${await createPost('t')}`);
  await page.getByRole('button', { name: 'Export to WAV' }).click();
  await page.getByLabel('Duration (seconds)').fill('1');
  await page.getByLabel('Fade out (seconds)').fill('0');

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const wav = await readFile(await (await downloading).path());

  expect(wav.length).toBe(44 + 8000 * 4);
  expect(wav.readInt16LE(44)).toBe(-32768);
  expect(wav.readInt16LE(44 + 128 * 4)).toBe(0);
});

test('The code of an exported post cannot reach the page', async ({ page }) => {
  await page.goto(`/post/${await createPost('window.localStorage.length')}`);
  await page.getByRole('button', { name: 'Export to WAV' }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();

  await expect(page.locator('.export-wav-modal .error-message')).toContainText('sandboxed');
});

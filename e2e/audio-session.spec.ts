import { test, expect, type Page } from '@playwright/test';
import { clearAndTypeInExpressionEditor } from './utils/editor-helpers';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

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

test.describe('system media controls', () => {
  const USER = { email: 'e2e+mediasession@example.com', password: 'password123' };
  const USERNAME = 'e2e_media_session';
  const TITLE = 'Lock screen test post';
  let postId: string;

  test.beforeAll(async () => {
    const user = await ensureTestUser(USER);
    await ensureTestUserProfile(USER.email, USERNAME);
    const { data, error } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: user.id,
        title: TITLE,
        expression: 't',
        mode: 'uint8',
        sample_rate: 8000,
        is_draft: false,
      })
      .select('id')
      .single();
    expect(error).toBeNull();
    postId = data!.id;
  });

  test.afterAll(async () => {
    await supabaseAdmin.from('posts').delete().eq('id', postId);
  });

  // The system controls act directly on the audio context, without going through the player
  async function exposeAudioContext(page: Page) {
    await page.addInitScript(() => {
      const Original = window.AudioContext;
      window.AudioContext = class extends Original {
        constructor(options?: AudioContextOptions) {
          super(options);
          (window as any).audioContext = this;
        }
      };
    });
  }
  const systemPause = (page: Page) => page.evaluate(() => (window as any).audioContext.suspend());
  const systemPlay = (page: Page) => page.evaluate(() => (window as any).audioContext.resume());
  const metadata = (page: Page) =>
    page.evaluate(() => {
      const value = navigator.mediaSession.metadata;
      return value && { title: value.title, artist: value.artist };
    });
  const footerButton = (page: Page) => page.locator('.transport-button.play');

  test('show the played post and stay in sync with the player', async ({ page }) => {
    await exposeAudioContext(page);
    await page.goto(`/post/${postId}`);
    await page.locator('.post-expression-play-button').first().click();

    await expect(footerButton(page)).toHaveText('❚❚');
    await expect.poll(() => metadata(page)).toEqual({ title: TITLE, artist: `@${USERNAME}` });

    await systemPause(page);
    await expect(footerButton(page)).toHaveText('▶');
    await systemPlay(page);
    await expect(footerButton(page)).toHaveText('❚❚');

    // Pausing in the app must not be mistaken for a pause by the system
    await footerButton(page).click();
    await expect(footerButton(page)).toHaveText('▶');
    await systemPlay(page);
    await page.waitForTimeout(300);
    await expect(footerButton(page)).toHaveText('▶');

    // After a pause by the system, the app's own button must restart playback
    await footerButton(page).click();
    await expect(footerButton(page)).toHaveText('❚❚');
    await systemPause(page);
    await expect(footerButton(page)).toHaveText('▶');
    await footerButton(page).click();
    await expect(footerButton(page)).toHaveText('❚❚');
    expect(await page.evaluate(() => (window as any).audioContext.state)).toBe('running');
  });

  test('time paused by the system is not counted as listening', async ({ page }) => {
    const durations: number[] = [];
    await page.route('**/rest/v1/play_events*', async (route) => {
      if (route.request().method() === 'POST') {
        durations.push(route.request().postDataJSON().duration_seconds);
      }
      await route.fulfill({ status: 201 });
    });
    await exposeAudioContext(page);
    await page.goto(`/post/${postId}`);
    await page.locator('.post-expression-play-button').first().click();
    await expect(footerButton(page)).toHaveText('❚❚');

    await page.waitForTimeout(1000);
    await systemPause(page);
    await expect.poll(() => durations).toHaveLength(1);
    await page.waitForTimeout(5000);
    await systemPlay(page);
    await page.waitForTimeout(1000);
    await footerButton(page).click();
    await expect.poll(() => durations).toHaveLength(2);
    // About 1 s each. The margin is for slow machines, but excludes the 5 s pause.
    expect(durations[0] + durations[1]).toBeLessThan(5);
  });
});

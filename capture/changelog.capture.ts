import { expect, test, type Page } from '@playwright/test';
import { supabaseAdmin } from '../e2e/utils/supabaseAdmin';
import { captureAnimation, captureStill } from './utils/media';
import {
  fixture,
  fixturePost,
  preparePage,
  seedDemoData,
  signIn,
  type DemoData,
} from './utils/seed';

/**
 * One test per visual of CHANGELOG.md. Run one with:
 *   npm run capture:changelog -- -g "focus mode"
 */

test.describe.configure({ mode: 'serial' });

let demo: DemoData;

test.beforeAll(async () => {
  demo = await seedDemoData();
});

test.beforeEach(async ({ page }) => {
  await preparePage(page);
});

function editorUrl(
  path: string,
  post: { title: string; expression: string; mode: string; sample_rate: number },
) {
  const { title, expression: expr, mode, sample_rate: sr } = post;
  const q = Buffer.from(JSON.stringify({ title, expr, mode, sr })).toString('base64');
  return `${path}?q=${encodeURIComponent(q)}`;
}

function postId(title: string): string {
  const id = demo.posts.get(title);
  if (!id) throw new Error(`[capture] No post "${title}" in the fixture`);
  return id;
}

async function waitForPosts(page: Page) {
  await expect(page.locator('.post-item').first()).toBeVisible();
  await expect(page.getByText('Loading posts…')).toHaveCount(0);
}

/** The page content, without the sidebar or the player. */
function content(page: Page) {
  return page.locator('main');
}

/**
 * The page content and the player below it, without the sidebar. The player bar is as wide
 * as the window: frame its first and last controls instead.
 */
function contentAndPlayer(page: Page) {
  return [
    page.locator('main'),
    page.locator('.footer > .transport-buttons'),
    page.locator('.footer > div:last-child'),
  ];
}

async function typeSlowly(page: Page, text: string) {
  await page.keyboard.type(text, { delay: 70 });
}

test('playlists', async ({ page }) => {
  const { data: playlist, error } = await supabaseAdmin
    .from('playlists')
    .insert({
      owner_id: demo.user.userId,
      title: 'Cozy tunes',
      description: 'Slow and soft ones.',
      visibility: 'public',
    })
    .select('id')
    .single();
  if (error) throw error;
  const titles = ['Lullaby', 'rêverie subaquatique', 'circular habits', 'str_arp'];
  const entries = titles.map((title, position) => ({
    playlist_id: playlist.id,
    post_id: postId(title),
    position,
  }));
  const { error: entriesError } = await supabaseAdmin.from('playlist_entries').insert(entries);
  if (entriesError) throw entriesError;

  await page.goto(`/playlists/${playlist.id}`);
  await waitForPosts(page);
  await page.locator('.post-item').first().getByText('▶').click();
  await expect(page.getByRole('button', { name: '❚❚' }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  await captureStill(page, 'playlists', { target: contentAndPlayer(page) });
});

test('play queue', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('player-autoskip-enabled', 'true');
  });
  await page.goto('/explore?tab=recent');
  await waitForPosts(page);
  await page.locator('.post-item').first().getByText('▶').click();
  await page.getByRole('button', { name: '▤' }).click();
  await expect(page.locator('.play-queue-container')).toBeVisible();
  await expect(page.locator('.footer-progress')).toBeVisible();

  await captureAnimation(page, 'play-queue', () => page.waitForTimeout(3000), {
    target: contentAndPlayer(page),
    holdMs: 0,
    frameIntervalMs: 120,
  });
});

test('focus mode', async ({ page }) => {
  await signIn(page);
  const post = fixturePost('String synthesis');
  await page.goto(editorUrl('/create/focus', post));
  await expect(page.getByText('Loading…')).toHaveCount(0);
  await expect(page.locator('.focus-header')).toBeVisible();

  await captureAnimation(
    page,
    'focus-mode',
    async () => {
      await page.locator('.transport-button.play').click();
      await page.waitForTimeout(2500);
      await page.getByRole('button', { name: 'Publish' }).click();
      await expect(page.locator('.publish-panel')).toBeVisible();
      await page.getByPlaceholder('Add an optional description').click();
      await typeSlowly(page, post.description ?? '');
    },
    { frameIntervalMs: 100 },
  );
});

test('snippets', async ({ page }) => {
  const snippet = fixture.snippets[0];
  await signIn(page);
  await page.goto(
    editorUrl('/create', { title: '', expression: '', mode: 'float', sample_rate: 48000 }),
  );
  const editor = page.locator('.expression-input .cm-content');
  await editor.click();
  // Inserting a snippet adds the comma.
  await page.keyboard.type('T=t/SR');

  await captureAnimation(
    page,
    'snippets',
    async () => {
      await page.getByRole('button', { name: '+ Insert snippet' }).click();
      await expect(page.getByRole('heading', { name: 'Insert snippet' })).toBeVisible();
      await page.waitForTimeout(600);
      await page.getByPlaceholder('Search for a snippet...').click();
      await typeSlowly(page, snippet.name);
      await expect(page.locator('.snippet-result-item').first()).toContainText(snippet.name);
      await page.waitForTimeout(600);
      await page.locator('.snippet-result-item').first().click();
      await expect(page.locator('.expression-input')).toContainText(snippet.snippet);
    },
    { target: content(page), frameIntervalMs: 100 },
  );
});

test('autocompletion', async ({ page }) => {
  await page.goto(
    editorUrl('/create', { title: '', expression: '', mode: 'float', sample_rate: 48000 }),
  );
  const editor = page.locator('.expression-input .cm-content');
  await editor.click();
  await page.keyboard.type('T=t/SR,\nmtof=n=>440*2**((n-69)/12),\n');

  const complete = async (prefix: string) => {
    await typeSlowly(page, prefix);
    await page.keyboard.press('Control+Space');
    await expect(page.locator('.cm-tooltip-autocomplete')).toBeVisible();
    await page.waitForTimeout(1000);
    await page.keyboard.press('Enter');
    await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  };

  await captureAnimation(
    page,
    'autocompletion',
    async () => {
      // cos(TAU*mtof(57)*T): a built-in, then a user-defined function.
      await complete('co');
      await typeSlowly(page, '(TAU*');
      await complete('mt');
      await typeSlowly(page, '(57)*T)');
    },
    { target: page.locator('.editor-box'), padding: 12, frameIntervalMs: 60 },
  );
});

test('theme editor', async ({ page }) => {
  await page.goto('/theme-editor');
  await page.getByRole('button', { name: '+ New theme' }).click();
  await page.getByPlaceholder('Theme name').fill('Midnight');

  const color = (label: string) =>
    page
      .locator('.te-variable-row')
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator('.te-hex-input');

  await page.waitForTimeout(800);

  await captureAnimation(
    page,
    'theme-editor',
    async () => {
      await page.waitForTimeout(800);
      // Background and text change together, so the page stays readable in between.
      await color('Background').fill('#16122b');
      await color('Primary text').fill('#e8e3ff');
      await color('Primary text').press('Enter');
      await page.waitForTimeout(700);
      for (const [label, value] of [
        ['Card background', '#211a3d'],
        ['Sidebar background', '#0f0b20'],
        ['Sidebar gradient accent', '#3a2470'],
        ['Accent color', '#ff7ac6'],
      ] as const) {
        await color(label).fill(value);
        await color(label).press('Enter');
        await page.waitForTimeout(700);
      }
      await page.getByLabel('CodeMirror theme').selectOption('aura');
      await page.waitForTimeout(500);
    },
    { target: content(page), frameIntervalMs: 80 },
  );
});

test('post categories', async ({ page }) => {
  await page.goto('/explore?tab=recent');
  await waitForPosts(page);
  const categories = page.getByRole('group', { name: 'Categories' });

  await captureAnimation(
    page,
    'post-categories',
    async () => {
      await page.waitForTimeout(800);
      // Each filter brings a different post to the top of the list.
      for (const name of ['Cover / remix', 'All', 'Experiment']) {
        await categories.getByRole('button', { name, exact: true }).click();
        await waitForPosts(page);
        await page.waitForTimeout(1200);
      }
    },
    { target: content(page), frameIntervalMs: 120 },
  );
});

test('textmode visualizer', async ({ page }) => {
  // The visualizer program comes from another post of the same user.
  const id = postId('rêverie subaquatique');
  const { error } = await supabaseAdmin
    .from('posts')
    .update({ textmode_program: fixture.textmodePrograms[0] })
    .eq('id', id);
  if (error) throw error;

  await page.goto(`/post/${id}`);
  const visualizer = page.locator('.textmode-visualizer').first();
  await expect(visualizer).toBeVisible();
  await page.waitForTimeout(1000);
  await visualizer.click();
  await expect(page.getByRole('button', { name: '❚❚' }).first()).toBeVisible();

  await captureAnimation(page, 'textmode-visualizer', () => page.waitForTimeout(3000), {
    target: visualizer,
    padding: 0,
    holdMs: 0,
    frameIntervalMs: 80,
  });
});

test('search filters', async ({ page }) => {
  await page.goto(`/search?by=${demo.user.username}&category=track,cover&sort=newest`);
  await page.getByRole('button', { name: /Filters/ }).click();
  await expect(page.locator('.search-filters')).toBeVisible();
  await waitForPosts(page);
  await captureStill(page, 'search-filters', { target: content(page) });
});

// Last: an active challenge changes the Explore tabs and the Create page.
test('weekly challenge', async ({ page }) => {
  const day = 24 * 3600_000;
  const now = Date.now();
  // Real themes of weeks 53 and 54. The top pick is staged.
  const { error } = await supabaseAdmin.from('weekly_challenges').insert([
    {
      week_number: 53,
      theme: 'No looping',
      tag: 'week53',
      starts_at: new Date(now - 10 * day).toISOString(),
      ends_at: new Date(now - 3 * day).toISOString(),
      winner_post_id: postId('hard random radio'),
    },
    {
      week_number: 54,
      theme: 'Lullaby',
      tag: 'week54',
      starts_at: new Date(now - 3 * day).toISOString(),
      ends_at: new Date(now + 4 * day).toISOString(),
    },
  ]);
  if (error) throw error;

  await page.goto('/');
  const weekly = page.locator('fieldset', { hasText: 'Bytebeat of the Week' });
  await expect(weekly).toBeVisible();
  await expect(weekly.getByText('Lullaby', { exact: false })).toBeVisible();
  await page.waitForTimeout(1000);
  await captureStill(page, 'weekly-challenge', { target: weekly, padding: 12 });
});

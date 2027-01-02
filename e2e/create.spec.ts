import { test, expect } from '@playwright/test';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession, signInAndInjectSession } from './utils/auth';

const TEST_USER_EMAIL = 'e2e+create@example.com';
const TEST_USER_PASSWORD = 'password123';
const TEST_USERNAME = 'e2e_create_user';

// Helper to type into CodeMirror editor
async function typeInExpressionEditor(page: import('@playwright/test').Page, text: string) {
  const editor = page.locator('.expression-input .cm-content');
  await editor.click();
  await page.keyboard.type(text);
}

async function seedActiveWeeklyChallenge(params: { weekNumber: number; theme: string }) {
  const now = new Date();
  const startsAt = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const endsAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  await supabaseAdmin.from('weekly_challenges').delete().not('id', 'is', null);

  const { error } = await supabaseAdmin.from('weekly_challenges').insert({
    week_number: params.weekNumber,
    theme: params.theme,
    tag: `week${params.weekNumber}`,
    starts_at: startsAt,
    ends_at: endsAt,
  });

  expect(error).toBeNull();
}

test.beforeAll(async () => {
  await ensureTestUser({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
});

test.beforeEach(async () => {
  await clearProfilesTable();
});

test.describe('Create page - unauthenticated', () => {
  test.beforeEach(async ({ page }) => {
    await clearSupabaseSession(page);
  });

  test('shows login prompt and hides save actions', async ({ page }) => {
    await page.goto('/create');

    await expect(page.getByText('Log in to publish a post')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save as draft' })).toHaveCount(0);
  });

  test('can still edit expression and use play button', async ({ page }) => {
    await page.goto('/create');

    await typeInExpressionEditor(page, 't');

    const playButton = page.getByRole('button', { name: 'Play' });
    await expect(playButton).toBeEnabled();
  });
});

test.describe('Create page - authenticated', () => {
  test.beforeEach(async ({ page }) => {
    await signInAndInjectSession(page, {
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD,
    });
    await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
  });

  test('mode option cycles through uint8 -> int8 -> float -> C -> funcbeat', async ({ page }) => {
    await page.goto('/create');

    const modeButton = page.getByRole('button', { name: 'uint8' });
    await expect(modeButton).toBeVisible();

    // Click to cycle to int8
    await modeButton.click();
    await expect(page.getByRole('button', { name: 'int8' })).toBeVisible();

    // Click to cycle to float
    await page.getByRole('button', { name: 'int8' }).click();
    await expect(page.getByRole('button', { name: 'float' })).toBeVisible();

    // Click to cycle to C
    await page.getByRole('button', { name: 'float' }).click();
    await expect(page.getByRole('button', { name: 'C', exact: true })).toBeVisible();
    await expect(page.getByText('C mode emulates the C language')).toBeVisible();

    // Click to cycle to funcbeat
    await page.getByRole('button', { name: 'C', exact: true }).click();
    await expect(page.getByRole('button', { name: 'funcbeat' })).toBeVisible();
    await expect(page.getByText('C mode emulates the C language')).toBeHidden();
    await expect(page.getByText('In funcbeat mode, the code runs once')).toBeVisible();

    // Click to cycle back to uint8
    await page.getByRole('button', { name: 'funcbeat' }).click();
    await expect(page.getByRole('button', { name: 'uint8' })).toBeVisible();
    await expect(page.getByText('In funcbeat mode, the code runs once')).toBeHidden();
  });

  test('accepts a decimal sample rate on long press', async ({ page }) => {
    await page.goto('/create');

    await page.getByRole('button', { name: '8kHz' }).click({ delay: 700 });
    await expect(page.getByRole('heading', { name: 'Sample rate' })).toBeVisible();

    const input = page.locator('.modal input[type="number"]');
    await input.clear();
    await input.pressSequentially('35498.66666');
    await page.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('button', { name: '35.498667kHz' })).toBeVisible();
  });

  test('sample rate cycles through presets on click', async ({ page }) => {
    await page.goto('/create');

    // Default is 8000 Hz
    const sampleRateButton = page.getByRole('button', { name: '8kHz' });
    await expect(sampleRateButton).toBeVisible();

    // Click to go to next preset (11025)
    await sampleRateButton.click();
    await expect(page.getByRole('button', { name: '11.025kHz' })).toBeVisible();
  });

  test('description field accepts input', async ({ page }) => {
    await page.goto('/create');

    const descriptionField = page.getByPlaceholder('Add an optional description');
    await expect(descriptionField).toBeVisible();

    await descriptionField.fill('This is a test description');
    await expect(descriptionField).toHaveValue('This is a test description');
  });

  test('weekly participation banner matches an exact #weekN token', async ({ page }) => {
    await seedActiveWeeklyChallenge({ weekNumber: 1, theme: 'Test Theme' });
    await page.goto('/create');

    await expect(page.getByText('Weekly challenge: Test Theme')).toBeVisible();

    const descriptionField = page.getByPlaceholder('Add an optional description');
    await descriptionField.fill('Participating!\n#week1');

    await expect(page.getByText('Taking part (#week1)')).toBeVisible();
  });

  test('weekly banner button adds the tag to the description', async ({ page }) => {
    await seedActiveWeeklyChallenge({ weekNumber: 1, theme: 'Test Theme' });
    await page.goto('/create');

    await page.getByRole('button', { name: 'Take part (#week1)' }).click();

    await expect(page.getByPlaceholder('Add an optional description')).toHaveValue('#week1');
    await expect(page.getByText('Taking part (#week1)')).toBeVisible();
  });

  test('weekly participation banner does not match #week1a', async ({ page }) => {
    await seedActiveWeeklyChallenge({ weekNumber: 1, theme: 'Test Theme' });
    await page.goto('/create');

    await expect(page.getByText('Weekly challenge: Test Theme')).toBeVisible();

    const descriptionField = page.getByPlaceholder('Add an optional description');
    await descriptionField.fill('Not a real tag: #week1a');

    await expect(page.getByText('Taking part (#week1)')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Take part (#week1)' })).toBeVisible();
  });

  test('weekly participation banner does not match a#week1', async ({ page }) => {
    await seedActiveWeeklyChallenge({ weekNumber: 1, theme: 'Test Theme' });
    await page.goto('/create');

    await expect(page.getByText('Weekly challenge: Test Theme')).toBeVisible();

    const descriptionField = page.getByPlaceholder('Add an optional description');
    await descriptionField.fill('Not a real tag: a#week1');

    await expect(page.getByText('Taking part (#week1)')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Take part (#week1)' })).toBeVisible();
  });

  test('publish button is disabled when expression is empty', async ({ page }) => {
    await page.goto('/create');

    const publishButton = page.getByRole('button', { name: 'Publish' });
    await expect(publishButton).toBeDisabled();
  });

  test('publish button is disabled when expression is invalid', async ({ page }) => {
    await page.goto('/create');

    await typeInExpressionEditor(page, 't +'); // Invalid: trailing operator

    const publishButton = page.getByRole('button', { name: 'Publish' });
    await expect(publishButton).toBeDisabled();

    // Should show validation error
    await expect(page.locator('.expression-preview')).toBeVisible();
  });

  test('publish button is enabled when expression is valid', async ({ page }) => {
    await page.goto('/create');

    await typeInExpressionEditor(page, 't');

    const publishButton = page.getByRole('button', { name: 'Publish' });
    await expect(publishButton).toBeEnabled();
  });

  test('saving as draft redirects to edit page', async ({ page }) => {
    await page.goto('/create');

    // Fill in expression
    await typeInExpressionEditor(page, 't * 2');

    // Click "Save as draft" button
    const draftButton = page.getByRole('button', { name: 'Save as draft' });
    await draftButton.click();

    // Should redirect to edit page
    await page.waitForURL(/\/edit\/[a-f0-9-]+/);
  });

  test('publishing post redirects to post detail page', async ({ page }) => {
    await page.goto('/create');

    // Fill in title
    const titleField = page.getByPlaceholder('Name your bytebeat expression');
    await titleField.fill('E2E Test Post');

    // Fill in expression
    await typeInExpressionEditor(page, 't >> 4');

    // Publish
    const publishButton = page.getByRole('button', { name: 'Publish' });
    await publishButton.click();

    // Should redirect to post detail page
    await page.waitForURL(/\/post\/[a-f0-9-]+/);
    await expect(page.getByRole('heading', { name: 'E2E Test Post' })).toBeVisible();
  });

  test('publishes with the picked category', async ({ page }) => {
    await page.goto('/create');

    await page.getByPlaceholder('Name your bytebeat expression').fill('Categorized post');
    await typeInExpressionEditor(page, 't >> 4');

    // Optional: nothing is picked at first, and a pick can be undone
    const group = page.getByRole('radiogroup', { name: 'Category' });
    await expect(group.getByRole('radio', { name: 'None' })).toBeChecked();
    await group.getByRole('radio', { name: 'Track' }).check();
    await group.getByRole('radio', { name: 'None' }).check();
    await expect(group.getByRole('radio', { name: 'Track' })).not.toBeChecked();

    await group.getByRole('radio', { name: 'Casual' }).check();
    await page.getByRole('button', { name: 'Publish' }).click();

    await page.waitForURL(/\/post\/[a-f0-9-]+/);
    await expect(page.getByRole('link', { name: 'Casual', exact: true })).toBeVisible();
  });

  test('only publishes valid C in C mode', async ({ page }) => {
    await page.goto('/create');
    await page.getByPlaceholder('Name your bytebeat expression').fill('Written in C');
    await typeInExpressionEditor(page, 't>>>4');
    const publishButton = page.getByRole('button', { name: 'Publish' });
    await expect(publishButton).toBeEnabled();

    // The same expression is checked again when the mode changes
    for (const mode of ['uint8', 'int8', 'float']) {
      await page.getByRole('button', { name: mode, exact: true }).click();
    }
    await expect(page.locator('.expression-preview')).toContainText('">>>" does not exist in C.');
    await expect(publishButton).toBeDisabled();

    await page.locator('.expression-input .cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('t/3*4');
    await expect(publishButton).toBeEnabled();
    await publishButton.click();

    await page.waitForURL(/\/post\/[a-f0-9-]+/);
    await expect(page.locator('.chip.mode')).toHaveText('C');
  });

  test('publishes a post in funcbeat mode', async ({ page }) => {
    await page.goto('/create');
    for (const mode of ['uint8', 'int8', 'float', 'C']) {
      await page.getByRole('button', { name: mode, exact: true }).click();
    }

    await typeInExpressionEditor(page, 't * 2');
    await expect(page.locator('.expression-preview')).toContainText('must return a function');
    const publishButton = page.getByRole('button', { name: 'Publish' });
    await expect(publishButton).toBeDisabled();

    await page.locator('.expression-input .cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('f = 440; return t => sin(t * f)');
    await page.getByPlaceholder('Name your bytebeat expression').fill('Funcbeat post');
    await expect(publishButton).toBeEnabled();
    await publishButton.click();

    await page.waitForURL(/\/post\/[a-f0-9-]+/);
    await expect(page.locator('.chip.mode')).toHaveText('funcbeat');
  });

  test('does not show a post in C mode whose expression is not valid C', async ({ page }) => {
    // The database cannot check the syntax: such a post can only be sent through the API
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('username', TEST_USERNAME)
      .single();
    const { data: post, error } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: profile!.id,
        title: 'Not C',
        expression: 't>>>4',
        is_draft: false,
        sample_rate: 8000,
        mode: 'c',
      })
      .select('id')
      .single();
    expect(error).toBeNull();

    await page.goto(`/post/${post!.id}`);
    await expect(page.getByText('This post contains an invalid expression.')).toBeVisible();
  });

  test('title field accepts input', async ({ page }) => {
    await page.goto('/create');

    const titleField = page.getByPlaceholder('Name your bytebeat expression');
    await titleField.fill('My Test Title');
    await expect(titleField).toHaveValue('My Test Title');
  });

  test('play button is disabled when expression is invalid', async ({ page }) => {
    await page.goto('/create');

    const playButton = page.getByRole('button', { name: 'Play' });

    // Empty expression
    await expect(playButton).toBeDisabled();

    // Invalid expression
    await typeInExpressionEditor(page, 't +');
    await expect(playButton).toBeDisabled();
  });

  test('play button is enabled when expression is valid', async ({ page }) => {
    await page.goto('/create');

    await typeInExpressionEditor(page, 't');

    const playButton = page.getByRole('button', { name: 'Play' });
    await expect(playButton).toBeEnabled();
  });

  test('saving post with tags in description shows clickable tags on detail page', async ({
    page,
  }) => {
    await page.goto('/create');

    // Fill in title
    const titleField = page.getByPlaceholder('Name your bytebeat expression');
    await titleField.fill('Post With Tags');

    // Fill in description with tags
    const descriptionField = page.getByPlaceholder('Add an optional description');
    await descriptionField.fill('Check out this #bytebeat #music creation!');

    // Fill in expression
    await typeInExpressionEditor(page, 't * 3');

    // Publish
    const publishButton = page.getByRole('button', { name: 'Publish' });
    await publishButton.click();

    // Should redirect to post detail page
    await page.waitForURL(/\/post\/[a-f0-9-]+/);

    // Verify tags are visible - both as chips and in description
    const bytebeatTags = page.getByRole('link', { name: '#bytebeat' });
    const musicTags = page.getByRole('link', { name: '#music' });

    await expect(bytebeatTags).toHaveCount(2); // chip + description
    await expect(musicTags).toHaveCount(2);

    // Click on the tag in the description
    const descriptionBytebeatTag = page
      .locator('.post-description-detail')
      .getByRole('link', { name: '#bytebeat' });
    await descriptionBytebeatTag.click();
    await page.waitForURL(/\/tags\/bytebeat/);
    await expect(page.getByRole('heading', { name: '#bytebeat' })).toBeVisible();
  });
});

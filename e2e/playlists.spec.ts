import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  ensureTestUser,
  clearProfilesTable,
  ensureTestUserProfile,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { clearSupabaseSession, signInAndInjectSession } from './utils/auth';

const TEST_USER_EMAIL = 'e2e+playlists@example.com';
const TEST_USER_PASSWORD = 'password123';
const TEST_USERNAME = 'e2e_playlist_user';

const TEST_USER2_EMAIL = 'e2e+playlists2@example.com';
const TEST_USER2_PASSWORD = 'password123';
const TEST_USERNAME2 = 'e2e_playlist_user2';

async function createTestPost(params: {
  userId: string;
  username: string;
  title: string;
  expression: string;
}) {
  const { data, error } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: params.userId,
      title: params.title,
      expression: params.expression,
      mode: 'uint8',
      sample_rate: 8000,
      is_draft: false,
    })
    .select('id')
    .single();

  expect(error).toBeNull();
  return data!.id as string;
}

async function createTestPlaylist(params: {
  userId: string;
  title: string;
  description?: string;
  visibility?: 'public' | 'unlisted' | 'private';
}) {
  const { data, error } = await supabaseAdmin
    .from('playlists')
    .insert({
      owner_id: params.userId,
      title: params.title,
      description: params.description || null,
      visibility: params.visibility || 'public',
    })
    .select('id')
    .single();

  expect(error).toBeNull();
  return data!.id as string;
}

async function addPostToPlaylist(playlistId: string, postId: string, position: number) {
  const { error } = await supabaseAdmin.from('playlist_entries').insert({
    playlist_id: playlistId,
    post_id: postId,
    position,
  });

  expect(error).toBeNull();
}

/** With the rights of a visitor, or of a user once signed in */
const createAnonClient = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** Row of a post in the list. The post shown large has its title there too. */
const playlistRow = (page: Page, title: string) =>
  page.locator('.playlist-player-list li').filter({ hasText: title });

async function clearPlaylistsAndEntries() {
  await supabaseAdmin.from('playlist_entries').delete().not('playlist_id', 'is', null);
  await supabaseAdmin.from('playlists').delete().not('id', 'is', null);
}

test.beforeAll(async () => {
  await ensureTestUser({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  await ensureTestUser({ email: TEST_USER2_EMAIL, password: TEST_USER2_PASSWORD });
});

test.beforeEach(async () => {
  await clearProfilesTable();
  await clearPlaylistsAndEntries();
});

test.describe('Playlists - unauthenticated', () => {
  test.beforeEach(async ({ page }) => {
    await clearSupabaseSession(page);
  });

  test('should display error message when accessing /playlists/new', async ({ page }) => {
    await page.goto('/playlists/new');
    await expect(page.getByText('Log in to create a playlist.')).toBeVisible();
  });

  test('should show login prompt on /playlists/new', async ({ page }) => {
    await page.goto('/playlists/new');
    const loginLink = page.getByRole('link', { name: /log in/i });
    await expect(loginLink).toBeVisible();
  });

  test('should view public playlist without authentication', async ({ page }) => {
    const { userId } = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);

    const postId = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Test Post',
      expression: 't*5',
    });

    const playlistId = await createTestPlaylist({
      userId,
      title: 'Public Test Playlist',
      description: 'A public playlist',
      visibility: 'public',
    });

    await addPostToPlaylist(playlistId, postId, 1);

    await page.goto(`/playlists/${playlistId}`);
    await expect(page.getByRole('heading', { name: 'Public Test Playlist' })).toBeVisible();
    await expect(page.getByText('A public playlist')).toBeVisible();
    await expect(playlistRow(page, 'Test Post')).toBeVisible();
  });

  test('should not show Edit button for public playlist when unauthenticated', async ({ page }) => {
    const { userId } = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);

    const playlistId = await createTestPlaylist({
      userId,
      title: 'Public Playlist',
      visibility: 'public',
    });

    await page.goto(`/playlists/${playlistId}`);
    await expect(page.getByRole('link', { name: /edit/i })).not.toBeVisible();
  });
});

test.describe('Playlists - create', () => {
  let userId: string;

  test.beforeEach(async ({ page }) => {
    const profile = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
    userId = profile.userId;
    await signInAndInjectSession(page, { email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  });

  test('should create a new public playlist', async ({ page }) => {
    await page.goto('/playlists/new');

    await expect(page.getByRole('heading', { name: /create a new playlist/i })).toBeVisible();

    await page.fill('input#title', 'My Test Playlist');
    await page.fill('textarea#description', 'This is a test playlist description');
    await page.selectOption('select#visibility', 'public');

    await page.click('button[type="submit"]');

    await page.waitForURL(/\/playlists\/[a-f0-9-]+$/);
    await expect(page.getByRole('heading', { name: 'My Test Playlist' })).toBeVisible();
    await expect(page.getByText('This is a test playlist description')).toBeVisible();
  });

  test('should create a private playlist', async ({ page }) => {
    await page.goto('/playlists/new');

    await page.fill('input#title', 'Private Playlist');
    await page.selectOption('select#visibility', 'private');

    await page.click('button[type="submit"]');

    await page.waitForURL(/\/playlists\/[a-f0-9-]+$/);
    await expect(page.getByText('private', { exact: true })).toBeVisible();
  });

  test('should show character count for title', async ({ page }) => {
    await page.goto('/playlists/new');

    const titleInput = page.locator('input#title');
    await titleInput.fill('Test');

    await expect(page.getByText('4/64')).toBeVisible();
  });

  test('should validate required title field', async ({ page }) => {
    await page.goto('/playlists/new');

    await page.click('button[type="submit"]');

    // HTML5 validation should prevent submission
    const titleInput = page.locator('input#title');
    await expect(titleInput).toHaveAttribute('required', '');
  });

  test('should allow canceling playlist creation', async ({ page }) => {
    await page.goto('/playlists/new');

    await page.fill('input#title', 'Test Playlist');

    await page.click('button:has-text("Cancel")');

    // Should navigate back
    await expect(page).not.toHaveURL(/\/playlists\/new/);
  });

  test('should create playlist with post from sourcePostId query param', async ({ page }) => {
    const postId = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Source Post',
      expression: 't*3',
    });

    await page.goto(`/playlists/new?sourcePostId=${postId}`);

    await page.fill('input#title', 'Playlist with Source Post');
    await page.click('button[type="submit"]');

    await page.waitForURL(/\/playlists\/[a-f0-9-]+$/);
    await expect(playlistRow(page, 'Source Post')).toBeVisible();
  });
});

test.describe('Playlists - view and play', () => {
  let userId: string;
  let playlistId: string;
  let postId1: string;
  let postId2: string;

  test.beforeEach(async ({ page }) => {
    const profile = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
    userId = profile.userId;

    postId1 = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'First Post',
      expression: 't*5',
    });

    postId2 = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Second Post',
      expression: 't*7',
    });

    playlistId = await createTestPlaylist({
      userId,
      title: 'Test Playlist',
      description: 'A test playlist with multiple posts',
      visibility: 'public',
    });

    await addPostToPlaylist(playlistId, postId1, 1);
    await addPostToPlaylist(playlistId, postId2, 2);

    await signInAndInjectSession(page, { email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  });

  test('should display playlist with all posts', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}`);

    await expect(page.getByRole('heading', { name: 'Test Playlist' })).toBeVisible();
    await expect(page.getByText('A test playlist with multiple posts')).toBeVisible();
    await expect(playlistRow(page, 'First Post')).toBeVisible();
    await expect(playlistRow(page, 'Second Post')).toBeVisible();
  });

  test('should show the code of the post being played', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}`);

    const selected = page.locator('.playlist-player-selected');
    await expect(selected).toContainText('First Post');
    await expect(selected).toContainText('t*5');

    await playlistRow(page, 'Second Post').getByRole('button').click();
    await expect(selected).toContainText('Second Post');
    await expect(selected).toContainText('t*7');
    await expect(selected.getByRole('button', { name: 'Stop Second Post' })).toBeVisible();

    // The selected post stays when playback stops
    await selected.getByRole('button', { name: 'Stop Second Post' }).click();
    await expect(selected.getByRole('button', { name: 'Play Second Post' })).toBeVisible();
  });

  test('should show the textmode visual of a post instead of its code', async ({ page }) => {
    const { error } = await supabaseAdmin
      .from('posts')
      .update({
        textmode_program: { code: 'module.exports.char = () => "#"', cols: 40, rows: 12, fps: 30 },
      })
      .eq('id', postId2);
    expect(error).toBeNull();

    await page.goto(`/playlists/${playlistId}`);

    const selected = page.locator('.playlist-player-selected');
    const visual = selected.getByTitle('Textmode visualizer');
    await expect(selected).toContainText('t*5');
    await expect(visual).toHaveCount(0);

    await playlistRow(page, 'Second Post').getByRole('button').click();
    await expect(visual.contentFrame().locator('#grid')).toContainText('####');
    await expect(selected).not.toContainText('t*7');
  });

  test('should keep the post being played in view along the list on a phone', async ({ page }) => {
    for (let position = 3; position <= 15; position++) {
      const postId = await createTestPost({
        userId,
        username: TEST_USERNAME,
        title: `Long List Post ${position}`,
        expression: `t*${position}`,
      });
      await addPostToPlaylist(playlistId, postId, position);
    }

    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto(`/playlists/${playlistId}`);
    await playlistRow(page, 'Long List Post 15').getByRole('button').click();

    const selected = page.locator('.playlist-player-selected');
    await expect(selected).toContainText('Long List Post 15');
    await expect(selected).toBeInViewport({ ratio: 0.95 });
    await expect(playlistRow(page, 'Long List Post 15')).toBeInViewport();
  });

  test('should show the size of the code in bytes and three tags at most', async ({ page }) => {
    await supabaseAdmin.from('posts').update({ expression: 't*5//é' }).eq('id', postId1);
    const names = ['pl-d', 'pl-b', 'pl-a', 'pl-c'];
    const { data: tags, error } = await supabaseAdmin
      .from('tags')
      .upsert(
        names.map((name) => ({ name })),
        { onConflict: 'name' },
      )
      .select('id');
    expect(error).toBeNull();
    const { error: linkError } = await supabaseAdmin
      .from('post_tags')
      .insert(tags!.map((tag) => ({ post_id: postId1, tag_id: tag.id })));
    expect(linkError).toBeNull();

    await page.goto(`/playlists/${playlistId}`);

    await expect(page.locator('.playlist-player-selected')).toContainText('7 bytes');
    await expect(playlistRow(page, 'First Post').getByRole('link')).toHaveText([
      '#pl-a',
      '#pl-b',
      '#pl-c',
    ]);
    await expect(playlistRow(page, 'Second Post').getByRole('link')).toHaveCount(0);
  });

  test('should copy the link of the playlist', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(`/playlists/${playlistId}?from=explore`);

    await page.getByRole('button', { name: 'Share' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(new RegExp(`/playlists/${playlistId}$`));
  });

  test('should show Edit button for own playlist', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}`);

    await expect(
      page.locator('.profile-title-row').getByRole('link', { name: 'Edit' }),
    ).toBeVisible();
  });

  test('should not show Edit button for other users playlist', async ({ page }) => {
    const { userId: user2Id } = await ensureTestUserProfile(TEST_USER2_EMAIL, TEST_USERNAME2);

    const otherPlaylistId = await createTestPlaylist({
      userId: user2Id,
      title: 'Other User Playlist',
      visibility: 'public',
    });

    await page.goto(`/playlists/${otherPlaylistId}`);

    await expect(page.getByRole('link', { name: /edit/i })).not.toBeVisible();
  });

  test('should display playlist visibility chip', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}`);

    await expect(page.locator('.chip:has-text("public")')).toBeVisible();
  });

  test('should show playlist owner username', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}`);

    await expect(page.locator('.playlist-header').getByText(`@${TEST_USERNAME}`)).toBeVisible();
  });
});

test.describe('Playlists - edit', () => {
  let userId: string;
  let playlistId: string;
  let postId1: string;
  let postId2: string;
  let postId3: string;

  test.beforeEach(async ({ page }) => {
    const profile = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
    userId = profile.userId;

    postId1 = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Post One',
      expression: 't*5',
    });

    postId2 = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Post Two',
      expression: 't*7',
    });

    postId3 = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Post Three',
      expression: 't*9',
    });

    playlistId = await createTestPlaylist({
      userId,
      title: 'Editable Playlist',
      description: 'Original description',
      visibility: 'public',
    });

    await addPostToPlaylist(playlistId, postId1, 1);
    await addPostToPlaylist(playlistId, postId2, 2);
    await addPostToPlaylist(playlistId, postId3, 3);

    await signInAndInjectSession(page, { email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  });

  test('should edit playlist title and description', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    await expect(page.getByRole('heading', { name: /edit playlist/i })).toBeVisible();

    const titleInput = page.locator('input[type="text"]').first();
    await titleInput.fill('Updated Playlist Title');

    const descriptionTextarea = page.locator('textarea').first();
    await descriptionTextarea.fill('Updated description');

    await page.click('button:has-text("Save changes")');

    await page.waitForURL(`/playlists/${playlistId}`);
    await expect(page.getByRole('heading', { name: 'Updated Playlist Title' })).toBeVisible();
    await expect(page.getByText('Updated description')).toBeVisible();
  });

  test('should change the visibility of a playlist', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    const visibility = page.getByLabel('Visibility');
    await expect(visibility).toHaveValue('public');
    await visibility.selectOption('Unlisted');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await page.waitForURL(`/playlists/${playlistId}`);
    await expect(page.getByText('unlisted', { exact: true })).toBeVisible();

    await page.goto(`/playlists/${playlistId}/edit`);
    await expect(visibility).toHaveValue('unlisted');
  });

  test('should only let the owner change the visibility in the database', async () => {
    const setVisibility = async (client: SupabaseClient, visibility: string) => {
      const { data } = await client
        .from('playlists')
        .update({ visibility })
        .eq('id', playlistId)
        .select('visibility');
      return data ?? [];
    };

    expect(await setVisibility(createAnonClient(), 'private')).toEqual([]);

    await ensureTestUser({ email: TEST_USER2_EMAIL, password: TEST_USER2_PASSWORD });
    const otherUser = createAnonClient();
    const { error: otherError } = await otherUser.auth.signInWithPassword({
      email: TEST_USER2_EMAIL,
      password: TEST_USER2_PASSWORD,
    });
    expect(otherError).toBeNull();
    expect(await setVisibility(otherUser, 'private')).toEqual([]);

    const { data: unchanged } = await supabaseAdmin
      .from('playlists')
      .select('visibility')
      .eq('id', playlistId)
      .single();
    expect(unchanged?.visibility).toBe('public');

    const owner = createAnonClient();
    const { error: ownerError } = await owner.auth.signInWithPassword({
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD,
    });
    expect(ownerError).toBeNull();
    expect(await setVisibility(owner, 'private')).toEqual([{ visibility: 'private' }]);
  });

  test('should display all playlist entries in edit mode', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    await expect(page.getByText('Post One')).toBeVisible();
    await expect(page.getByText('Post Two')).toBeVisible();
    await expect(page.getByText('Post Three')).toBeVisible();
  });

  test('should remove post from playlist', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    // Find and click the Remove button for "Post Two"
    const postTwoRow = page.locator('li:has-text("Post Two")');
    await postTwoRow.locator('button:has-text("Remove")').click();

    // Post should still be visible until saved (just marked for removal)
    await expect(page.getByText('Post Two')).not.toBeVisible();

    await page.click('button:has-text("Save changes")');

    await page.waitForURL(`/playlists/${playlistId}`);
    await expect(playlistRow(page, 'Post One')).toBeVisible();
    await expect(playlistRow(page, 'Post Two')).not.toBeVisible();
    await expect(playlistRow(page, 'Post Three')).toBeVisible();
  });

  test('should save the order at once and only for the owner', async () => {
    const getPostIds = async () => {
      const { data } = await supabaseAdmin
        .from('playlist_entries')
        .select('post_id, position')
        .eq('playlist_id', playlistId)
        .order('position');
      expect(data!.map((entry) => entry.position)).toEqual(data!.map((_, index) => index + 1));
      return data!.map((entry) => entry.post_id);
    };
    const client = createAnonClient();
    const save = () =>
      client.rpc('save_playlist_entries', {
        p_playlist_id: playlistId,
        p_post_ids: [postId3],
        p_removed_post_ids: [postId2],
      });

    expect((await save()).error).not.toBeNull();

    await client.auth.signInWithPassword({
      email: TEST_USER2_EMAIL,
      password: TEST_USER2_PASSWORD,
    });
    await save();
    expect(await getPostIds()).toEqual([postId1, postId2, postId3]);

    await client.auth.signInWithPassword({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
    expect((await save()).error).toBeNull();
    expect(await getPostIds()).toEqual([postId3, postId1]);
  });

  test('should cancel editing without saving changes', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    const titleInput = page.locator('input[type="text"]').first();
    await titleInput.fill('This Should Not Save');

    await page.click('button:has-text("Cancel")');

    await page.waitForURL(`/playlists/${playlistId}`);
    await expect(page.getByRole('heading', { name: 'Editable Playlist' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'This Should Not Save' })).not.toBeVisible();
  });

  test('should show drag handles for reordering', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    const dragHandles = page.locator('span[aria-label="Drag handle"]');
    await expect(dragHandles).toHaveCount(3);
  });

  test('should prevent non-owner from accessing edit page', async ({ page }) => {
    await ensureTestUserProfile(TEST_USER2_EMAIL, TEST_USERNAME2);

    await clearSupabaseSession(page);
    await signInAndInjectSession(page, {
      email: TEST_USER2_EMAIL,
      password: TEST_USER2_PASSWORD,
    });

    await page.goto(`/playlists/${playlistId}/edit`);

    await expect(page.getByText(/you don't have permission to edit this playlist/i)).toBeVisible();
  });

  test('should disable save button when title is empty', async ({ page }) => {
    await page.goto(`/playlists/${playlistId}/edit`);

    const titleInput = page.locator('input[type="text"]').first();
    await titleInput.fill('');

    const saveButton = page.locator('button:has-text("Save changes")');
    await expect(saveButton).toBeDisabled();
  });
});

test.describe('Playlists - add to playlist from post detail', () => {
  let userId: string;
  let postId: string;
  let playlistId: string;

  test.beforeEach(async ({ page }) => {
    const profile = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
    userId = profile.userId;

    postId = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Test Post for Playlist',
      expression: 't*5',
    });

    playlistId = await createTestPlaylist({
      userId,
      title: 'Target Playlist',
      visibility: 'public',
    });

    await signInAndInjectSession(page, { email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  });

  test('should add post to playlist from post detail page', async ({ page }) => {
    await page.goto(`/post/${postId}`);

    // Click the "Add to playlist" button
    await page.click('button:has-text("Add to playlist")');

    // Modal should appear
    await expect(page.getByRole('heading', { name: 'Add to playlist' })).toBeVisible();
    await expect(page.getByText('Target Playlist')).toBeVisible();

    // Click Add button for the playlist
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    // Wait for success
    await expect(page.getByText('Playlists (1)')).toBeVisible();

    // Navigate to playlist and verify post is there
    await page.goto(`/playlists/${playlistId}`);
    await expect(playlistRow(page, 'Test Post for Playlist')).toBeVisible();
  });

  test('should show "Already in playlist" when post is already added', async ({ page }) => {
    await addPostToPlaylist(playlistId, postId, 1);

    await page.goto(`/post/${postId}`);
    await page.click('button:has-text("Add to playlist")');

    await expect(page.getByText('Target Playlist')).toBeVisible();
    const addButton = page.locator('li:has-text("Target Playlist")').locator('button');
    await expect(addButton).toBeDisabled();
    await expect(addButton).toHaveText('Added');
  });

  test('should list an unlisted playlist on its posts for its owner only', async ({ page }) => {
    const unlistedId = await createTestPlaylist({
      userId,
      title: 'Unlisted Target',
      visibility: 'unlisted',
    });
    await addPostToPlaylist(playlistId, postId, 1);
    await addPostToPlaylist(unlistedId, postId, 1);

    await page.goto(`/post/${postId}`);
    await expect(page.getByText('Playlists (2)')).toBeVisible();

    await clearSupabaseSession(page);
    await page.goto(`/post/${postId}`);
    await page.getByText('Playlists (1)').click();
    await expect(page.getByText('Target Playlist')).toBeVisible();
    await expect(page.getByText('Unlisted Target')).toHaveCount(0);
  });
});

test.describe('Playlists - visibility', () => {
  let userId: string;
  let publicPlaylistId: string;
  let unlistedPlaylistId: string;
  let privatePlaylistId: string;

  test.beforeEach(async ({ page }) => {
    const profile = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
    userId = profile.userId;

    publicPlaylistId = await createTestPlaylist({
      userId,
      title: 'Public Playlist',
      visibility: 'public',
    });

    unlistedPlaylistId = await createTestPlaylist({
      userId,
      title: 'Unlisted Playlist',
      visibility: 'unlisted',
    });

    privatePlaylistId = await createTestPlaylist({
      userId,
      title: 'Private Playlist',
      visibility: 'private',
    });

    await signInAndInjectSession(page, { email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  });

  test('should access public playlist when authenticated', async ({ page }) => {
    await page.goto(`/playlists/${publicPlaylistId}`);
    await expect(page.getByRole('heading', { name: 'Public Playlist' })).toBeVisible();
  });

  test('should access unlisted playlist when authenticated', async ({ page }) => {
    await page.goto(`/playlists/${unlistedPlaylistId}`);
    await expect(page.getByRole('heading', { name: 'Unlisted Playlist' })).toBeVisible();
  });

  test('should access private playlist as owner', async ({ page }) => {
    await page.goto(`/playlists/${privatePlaylistId}`);
    await expect(page.getByRole('heading', { name: 'Private Playlist' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
  });

  test('should open an unlisted playlist with its link only', async ({ page }) => {
    const postId = await createTestPost({
      userId,
      username: TEST_USERNAME,
      title: 'Unlisted Song',
      expression: 't*5',
    });
    const ids = [publicPlaylistId, unlistedPlaylistId, privatePlaylistId];
    for (const id of ids) await addPostToPlaylist(id, postId, 1);

    const client = createAnonClient();
    const getReadableIds = async () => {
      const playlists = await client.from('playlists').select('id').in('id', ids);
      const entries = await client
        .from('playlist_entries')
        .select('playlist_id')
        .in('playlist_id', ids);
      return [
        playlists.data!.map((row) => row.id).sort(),
        entries.data!.map((row) => row.playlist_id).sort(),
      ];
    };
    expect(await getReadableIds()).toEqual([[publicPlaylistId], [publicPlaylistId]]);

    await client.auth.signInWithPassword({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
    const all = [...ids].sort();
    expect(await getReadableIds()).toEqual([all, all]);

    await clearSupabaseSession(page);
    await page.goto(`/playlists/${unlistedPlaylistId}`);
    await expect(page.getByRole('heading', { name: 'Unlisted Playlist' })).toBeVisible();
    await expect(page.getByText('Unlisted Song').first()).toBeVisible();
  });
});

test.describe('Playlists - explore page', () => {
  test.beforeEach(async ({ page }) => {
    const { userId } = await ensureTestUserProfile(TEST_USER_EMAIL, TEST_USERNAME);
    const titles = ['Song A', 'Song B', 'Song C'];
    const postIds: string[] = [];
    for (const [index, title] of titles.entries()) {
      postIds.push(
        await createTestPost({
          userId,
          username: TEST_USERNAME,
          title,
          expression: `t*${index + 5}`,
        }),
      );
    }

    const first = await createTestPlaylist({
      userId,
      title: 'Explore Playlist 1',
      description: 'First playlist',
    });
    for (const [index, postId] of postIds.entries()) {
      await addPostToPlaylist(first, postId, index + 1);
    }
    const second = await createTestPlaylist({ userId, title: 'Explore Playlist 2' });
    await addPostToPlaylist(second, postIds[2], 1);
    await createTestPlaylist({ userId, title: 'Empty Playlist' });

    await signInAndInjectSession(page, { email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  });

  const playlistCard = (page: Page, title: string) =>
    page.locator('.playlist-card').filter({ hasText: title });

  test('should display playlists on explore page', async ({ page }) => {
    await page.goto('/explore');

    // Switch to playlists tab
    await page.selectOption('select', 'playlists');

    const card = playlistCard(page, 'Explore Playlist 1');
    await expect(card).toContainText(`by @${TEST_USERNAME}`);
    await expect(card).toContainText('First playlist');
    await expect(card).toContainText('3 posts');
    await expect(card).toContainText('Song A, Song B');
    await expect(card).toContainText('+1');
    await expect(playlistCard(page, 'Explore Playlist 2')).toContainText('1 post');
    await expect(page.getByText('Empty Playlist')).toHaveCount(0);

    await card.getByRole('link', { name: 'Explore Playlist 1' }).click();
    await expect(page.getByRole('heading', { name: 'Explore Playlist 1' })).toBeVisible();
  });

  test('should search playlists by title and description', async ({ page }) => {
    await page.goto('/explore?type=playlists');
    await expect(page.locator('.playlist-card')).toHaveCount(2);

    const field = page.getByRole('searchbox', { name: 'Search playlists' });
    // One word from the description, one from the title
    await field.fill('first EXPL');
    await field.press('Enter');
    await expect(page.locator('.playlist-card')).toHaveCount(1);
    await expect(playlistCard(page, 'Explore Playlist 1').locator('mark')).toHaveText([
      'Expl',
      'First',
    ]);

    // The search is still there when coming back from a playlist
    await page.getByRole('link', { name: 'Explore Playlist 1' }).click();
    await expect(page.getByRole('heading', { name: 'Explore Playlist 1' })).toBeVisible();
    await page.goBack();
    await expect(field).toHaveValue('first EXPL');
    await expect(page.locator('.playlist-card')).toHaveCount(1);

    await field.fill('100%, (nothing)');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('No playlists match “100%, (nothing)”.')).toBeVisible();

    await field.fill('');
    await expect(page.locator('.playlist-card')).toHaveCount(2);
  });

  test('should play a playlist from its card', async ({ page }) => {
    await page.goto('/explore');
    await page.selectOption('select', 'playlists');

    const first = playlistCard(page, 'Explore Playlist 1');
    const second = playlistCard(page, 'Explore Playlist 2');
    await first.getByRole('button', { name: 'Play Explore Playlist 1' }).click();
    await expect(page.locator('.played-post-name')).toContainText('Song A');
    await expect(first.getByRole('button', { name: 'Stop Explore Playlist 1' })).toBeVisible();

    await second.getByRole('button', { name: 'Play Explore Playlist 2' }).click();
    await expect(page.locator('.played-post-name')).toContainText('Song C');
    await expect(first.getByRole('button', { name: 'Play Explore Playlist 1' })).toBeVisible();

    await second.getByRole('button', { name: 'Stop Explore Playlist 2' }).click();
    await expect(second.getByRole('button', { name: 'Play Explore Playlist 2' })).toBeVisible();
  });

  test('should show empty playlists on the profile of their owner', async ({ page }) => {
    await page.goto(`/u/${TEST_USERNAME}?tab=playlists`);

    await expect(playlistCard(page, 'Explore Playlist 1')).toContainText('Song A, Song B');
    await expect(playlistCard(page, 'Empty Playlist')).toContainText('0 posts');
    await expect(
      playlistCard(page, 'Empty Playlist').getByRole('button', { name: 'Play Empty Playlist' }),
    ).toBeDisabled();
  });
});

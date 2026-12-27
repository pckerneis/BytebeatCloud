import { test, expect } from '@playwright/test';
import {
  ensureTestUser,
  ensureTestUserProfile,
  clearProfilesTable,
  supabaseAdmin,
} from './utils/supabaseAdmin';
import { signInAndInjectSession } from './utils/auth';

const VOTER = { email: 'e2e+votes_voter@example.com', password: 'password123' };
const AUTHOR = { email: 'e2e+votes_author@example.com', password: 'password123' };
const HOUR = 60 * 60 * 1000;

const fromNow = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

let voterId: string;
let authorId: string;
let challengeId: number;

async function insertEntry(title: string, profileId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: profileId,
      title,
      description: '#week1',
      expression: 't>>4',
      mode: 'uint8',
      sample_rate: 8000,
      is_draft: false,
    })
    .select('id')
    .single();
  expect(error).toBeNull();

  const { data: tag } = await supabaseAdmin
    .from('tags')
    .upsert({ name: 'week1' }, { onConflict: 'name' })
    .select('id')
    .single();
  await supabaseAdmin
    .from('post_tags')
    .upsert({ post_id: data!.id, tag_id: tag!.id }, { onConflict: 'post_id,tag_id' });
  return data!.id;
}

test.beforeEach(async () => {
  await supabaseAdmin.from('weekly_challenges').delete().not('id', 'is', null);
  await supabaseAdmin.from('posts').delete().not('id', 'is', null);
  await clearProfilesTable();

  voterId = (await ensureTestUser(VOTER)).id;
  authorId = (await ensureTestUser(AUTHOR)).id;
  await ensureTestUserProfile(VOTER.email, 'votes_voter');
  await ensureTestUserProfile(AUTHOR.email, 'votes_author');

  const { data, error } = await supabaseAdmin
    .from('weekly_challenges')
    .insert({
      week_number: 1,
      theme: 'Votes',
      tag: 'week1',
      starts_at: fromNow(-24),
      ends_at: fromNow(24),
      votes_per_person: 1,
    })
    .select('id')
    .single();
  expect(error).toBeNull();
  challengeId = data!.id;
});

test.afterEach(async () => {
  await supabaseAdmin.from('weekly_challenges').delete().not('id', 'is', null);
});

test('a visitor votes, runs out of votes, and takes a vote back', async ({ page }) => {
  await insertEntry('First entry', authorId);
  await insertEntry('Second entry', authorId);
  await insertEntry('My entry', voterId);
  await signInAndInjectSession(page, VOTER);
  await page.goto('/explore?tab=weekly');

  const entry = (title: string) => page.locator('.post-item', { hasText: title });
  const first = entry('First entry').locator('.vote-button');
  const second = entry('Second entry').locator('.vote-button');

  await expect(page.locator('.votes-left')).toHaveText('You have 1 of 1 votes left.');
  await expect(entry('My entry').locator('.vote-count-readonly')).toHaveText('0 votes');
  await expect(entry('My entry').locator('.vote-button')).toHaveCount(0);

  await first.click();
  await expect(first).toHaveText('Voted');
  await expect(second).toBeDisabled();

  await page.reload();
  await expect(first).toHaveText('Voted');

  await first.click();
  await expect(first).toHaveText('Vote');
  await expect(second).toBeEnabled();
});

test('there is no vote button in weeks decided by favorites', async ({ page }) => {
  await supabaseAdmin
    .from('weekly_challenges')
    .update({ votes_per_person: null })
    .eq('id', challengeId);
  await insertEntry('First entry', authorId);
  await page.goto('/explore?tab=weekly');

  await expect(page.locator('.post-item')).toHaveCount(1);
  await expect(page.locator('.vote-button')).toHaveCount(0);
});

test('the database refuses votes for own posts and beyond the limit', async () => {
  const first = await insertEntry('First entry', authorId);
  const second = await insertEntry('Second entry', authorId);
  const own = await insertEntry('My entry', voterId);
  const vote = (postId: string) =>
    supabaseAdmin.from('votes').insert({ profile_id: voterId, post_id: postId });

  expect((await vote(own)).error?.message).toContain('your own post');
  expect((await vote(first)).error).toBeNull();
  expect((await vote(second)).error?.message).toContain('No votes left');
});

test('votes win over favorites, then the winner is notified and the podium shown', async ({
  page,
}) => {
  const favorited = await insertEntry('Favorited entry', authorId);
  const voted = await insertEntry('Voted entry', authorId);
  await supabaseAdmin.from('favorites').insert({ profile_id: voterId, post_id: favorited });
  await supabaseAdmin.from('votes').insert({ profile_id: voterId, post_id: voted });

  // Votes stay hidden until the end of the week
  const { data: podium } = await supabaseAdmin.rpc('get_latest_weekly_podium');
  expect(podium).toEqual([]);

  await supabaseAdmin
    .from('weekly_challenges')
    .update({ ends_at: new Date().toISOString() })
    .eq('id', challengeId);
  const { error } = await supabaseAdmin.rpc('finalize_current_week');
  expect(error).toBeNull();

  const { data: challenge } = await supabaseAdmin
    .from('weekly_challenges')
    .select('winner_post_id')
    .eq('id', challengeId)
    .single();
  expect(challenge!.winner_post_id).toBe(voted);

  const { data: notifications } = await supabaseAdmin
    .from('notifications')
    .select('user_id')
    .eq('event_type', 'weekly_winner')
    .eq('post_id', voted);
  expect(notifications).toEqual([{ user_id: authorId }]);

  // The homepage shows the last winner during the next challenge
  await supabaseAdmin.from('weekly_challenges').insert({
    week_number: 2,
    theme: 'Next',
    tag: 'week2',
    starts_at: fromNow(-1),
    ends_at: fromNow(24),
  });
  await page.goto('/');
  await expect(page.locator('.weekly-podium li')).toHaveText([
    /Voted entry by @votes_author — 1 vote$/,
  ]);

  // The podium is final, even if a vote disappears afterwards
  await supabaseAdmin.from('votes').delete().eq('post_id', voted);
  await page.goto('/weekly-hall-of-fame');
  await expect(page.locator('.weekly-podium li')).toHaveText([
    /Voted entry by @votes_author — 1 vote$/,
  ]);
});

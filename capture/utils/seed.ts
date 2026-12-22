import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import {
  ensureTestUser,
  ensureTestUserProfile,
  supabaseAdmin,
} from '../../e2e/utils/supabaseAdmin';
import { signInAndInjectSession } from '../../e2e/utils/auth';

/** The user whose public work illustrates the changelog. See capture/export-fixture.mjs. */
const FIXTURE_USERNAME = 'pck404';
const EMAIL = 'capture@example.com';
const PASSWORD = 'password123';

export interface FixturePost {
  title: string;
  expression: string;
  description: string | null;
  mode: 'uint8' | 'int8' | 'float';
  sample_rate: number;
  category: 'track' | 'cover' | 'experiment' | 'casual' | null;
  license: string;
  published_at: string;
}

export interface TextmodeProgram {
  code: string;
  cols: number;
  rows: number;
  fps: number;
}

interface Fixture {
  username: string;
  posts: FixturePost[];
  textmodePrograms: TextmodeProgram[];
  snippets: { name: string; snippet: string; description: string }[];
}

export const fixture: Fixture = JSON.parse(
  readFileSync(join(__dirname, '../fixtures', `${FIXTURE_USERNAME}.json`), 'utf-8'),
);

export interface DemoData {
  user: { userId: string; username: string; email: string };
  /** Post ids by title. */
  posts: Map<string, string>;
}

export async function seedDemoData(): Promise<DemoData> {
  await ensureTestUser({ email: EMAIL, password: PASSWORD });
  const profile = await ensureTestUserProfile(EMAIL, fixture.username);
  const user = { ...profile, email: EMAIL };

  const posts = new Map<string, string>();
  for (const post of fixture.posts) {
    posts.set(post.title, await insertPost(user.userId, post));
  }

  if (fixture.snippets.length > 0) {
    const { error } = await supabaseAdmin
      .from('snippets')
      .insert(fixture.snippets.map((s) => ({ ...s, is_public: true, profile_id: user.userId })));
    if (error) throw error;
  }

  return { user, posts };
}

export async function insertPost(
  profileId: string,
  post: FixturePost,
  extra: { textmode_program?: TextmodeProgram } = {},
) {
  const { data, error } = await supabaseAdmin
    .from('posts')
    .insert({
      profile_id: profileId,
      title: post.title,
      expression: post.expression,
      description: post.description ?? '',
      category: post.category,
      license: post.license,
      mode: post.mode,
      sample_rate: post.sample_rate,
      textmode_program: extra.textmode_program ?? null,
      is_draft: false,
      published_at: post.published_at,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

export function fixturePost(title: string): FixturePost {
  const post = fixture.posts.find((p) => p.title === title);
  if (!post) throw new Error(`[capture] No post "${title}" in the fixture`);
  return post;
}

/** Signs in as the fixture user, before the page loads. */
export async function signIn(page: Page) {
  await signInAndInjectSession(page, { email: EMAIL, password: PASSWORD });
}

/** Common page state for every capture: default theme, no first-visit tooltips. */
export async function preparePage(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('ui-theme', 'default');
    window.localStorage.setItem('hint-dismissed-enter-focus-mode-fork', 'true');
    window.localStorage.setItem('hint-dismissed-exit-focus-mode', 'true');
    // Hide the Next.js development indicator.
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal { display: none !important; }';
      document.documentElement.appendChild(style);
    });
  });
}

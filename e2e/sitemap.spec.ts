import { test, expect } from '@playwright/test';
import { ensureTestUser, ensureTestUserProfile, supabaseAdmin } from './utils/supabaseAdmin';

const EMAIL = 'e2e+sitemap@example.com';

test('the sitemap lists published posts and their tags, not drafts', async ({ request }) => {
  const user = await ensureTestUser({ email: EMAIL, password: 'password123' });
  await ensureTestUserProfile(EMAIL, 'e2e_sitemap_user');

  const insertPost = async (title: string, isDraft: boolean, tag: string) => {
    const { data: post, error } = await supabaseAdmin
      .from('posts')
      .insert({
        profile_id: user.id,
        title,
        expression: 't',
        is_draft: isDraft,
        sample_rate: 8000,
        mode: 'uint8',
      })
      .select('id')
      .single();
    expect(error).toBeNull();
    const { data: tagRow } = await supabaseAdmin
      .from('tags')
      .upsert({ name: tag }, { onConflict: 'name' })
      .select('id')
      .single();
    await supabaseAdmin.from('post_tags').insert({ post_id: post!.id, tag_id: tagRow!.id });
    return post!.id as string;
  };

  const published = await insertPost('Published', false, 'sitemap-published');
  const draft = await insertPost('Draft', true, 'sitemap-draft');

  const response = await request.get('/sitemap.xml');
  expect(response.status()).toBe(200);
  const xml = await response.text();

  expect(xml).toContain(`/post/${published}</loc>`);
  expect(xml).toContain('/tags/sitemap-published</loc>');
  expect(xml).not.toContain(draft);
  expect(xml).not.toContain('sitemap-draft');

  await supabaseAdmin.from('posts').delete().eq('profile_id', user.id);
});

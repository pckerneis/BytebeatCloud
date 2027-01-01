import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/supabaseClient', () => ({ supabase: {} }));

import { selectPostList } from '../../src/services/postExpressions';

describe('selectPostList', () => {
  const rows = { data: [{ id: 'a' }], error: null };

  it('asks for the beginning of the code', async () => {
    const request = vi.fn(async () => rows);
    expect(await selectPostList(request)).toBe(rows);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expect.stringContaining('expression_preview'));
  });

  it('gets the whole code while the database does not offer its beginning', async () => {
    const request = vi.fn(async (columns: string) =>
      columns === '*' ? rows : { data: null, error: { code: '42703' } },
    );
    expect(await selectPostList(request)).toBe(rows);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a request that failed for another reason', async () => {
    const failure = { data: null, error: { code: '57014' } };
    const request = vi.fn(async () => failure);
    expect(await selectPostList(request)).toBe(failure);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

import { describe, it, expect } from 'vitest';
import { fetchAllRows } from '../../src/utils/fetch-all-rows';

const table = (count: number) => {
  const rows = Array.from({ length: count }, (_, i) => i);
  return async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null });
};

describe('fetchAllRows', () => {
  it.each([0, 3, 1000, 2500])('reads all of %i rows, once each', async (count) => {
    const rows = await fetchAllRows<number>(table(count));
    expect(rows).toEqual(Array.from({ length: count }, (_, i) => i));
  });

  it('throws instead of returning an incomplete list', async () => {
    const getPage = async (from: number, to: number) =>
      from === 0 ? table(2000)(from, to) : { data: null, error: { message: 'timeout' } };
    await expect(fetchAllRows(getPage)).rejects.toThrow('timeout');
  });
});

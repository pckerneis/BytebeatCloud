// Supabase returns at most 1000 rows per request, whatever the requested limit
const PAGE_SIZE = 1000;

type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

/**
 * Reads every row of a query, one page at a time. `getPage` receives the first and last
 * positions of a page, and needs a stable order. Throws if a page cannot be read.
 */
export async function fetchAllRows<T>(getPage: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = [];

  for (;;) {
    const { data, error } = await getPage(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

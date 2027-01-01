import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../lib/supabaseClient';
import { PostList, type PostHighlight, type PostRow } from '../components/PostList';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { restorePostListScroll, usePostListScroll } from '../hooks/usePostListScroll';
import { deletePostList, getPostList, postListKey, savePostList } from '../services/postListCache';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';
import { enrichWithTags } from '../utils/tags';
import { validateExpression } from '../utils/expression-validator';
import { highlightTerms } from '../utils/highlight';
import { hasVisibleTitle } from '../utils/post-format';
import { SearchForm } from '../components/SearchForm';
import {
  EMPTY_SEARCH_FILTERS,
  countActiveFilters,
  getSort,
  hasSearchCriteria,
  parseSearchQuery,
  toSearchParams,
  toSearchQuery,
  type SearchFilters,
  type SearchSort,
} from '../model/searchFilters';
import { MODE_FILTERS } from '../model/expression';
import { CATEGORY_FILTERS } from '../model/postCategory';
import { fetchPostLabel, findUnknownUsername } from '../services/searchClient';

/** All terms are always marked, whatever part of them the search matched */
function toHighlights(posts: PostRow[], terms: string): Record<string, PostHighlight> {
  const tokens = terms.split(/\s+/).filter((t) => t.length > 0);
  if (tokens.length === 0) return {};
  return Object.fromEntries(
    posts.map((post) => [
      post.id,
      {
        title: hasVisibleTitle(post.title) ? highlightTerms(post.title, tokens) : undefined,
        description: post.description ? highlightTerms(post.description, tokens) : undefined,
      },
    ]),
  );
}

const PERIOD_LABELS = { week: 'Past week', month: 'Past month', year: 'Past year' };

export default function SearchPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useSupabaseAuth();
  const userId = user ? ((user as any).id as string) : undefined;

  // The address holds the state of the search. searchKey only changes with it, unlike router.query.
  const searchKey = JSON.stringify(parseSearchQuery(router.query));
  const filters = useMemo(() => JSON.parse(searchKey) as SearchFilters, [searchKey]);
  const { terms } = filters;
  const isSearching = hasSearchCriteria(filters);
  const activeFilters = countActiveFilters(filters);
  const hasBack = router.query.back === '1';

  const [unknownUsername, setUnknownUsername] = useState<string | null>(null);
  const [postLabels, setPostLabels] = useState<Record<string, string>>({});

  const forkOfPostId = filters.forkOf && !filters.forkOf.startsWith('@') ? filters.forkOf : null;
  const forkOfLabel = forkOfPostId ? postLabels[forkOfPostId] ?? '…' : filters.forkOf;

  useEffect(() => {
    if (!forkOfPostId) return;
    let cancelled = false;
    void fetchPostLabel(forkOfPostId).then((label) => {
      if (!cancelled) {
        setPostLabels((prev) => ({ ...prev, [forkOfPostId]: label ?? 'unknown post' }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [forkOfPostId]);

  const [posts, setPosts] = useState<PostRow[]>([]);
  const highlights = useMemo(() => toHighlights(posts, terms), [posts, terms]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadedPageRef = useRef(-1);
  // Changes when the visitor submits the same search again
  const [refreshCount, setRefreshCount] = useState(0);
  const currentFetchRef = useRef(0);
  const listKey = postListKey(userId, 'search', searchKey);
  const takeBackNavigation = usePostListScroll(isSearching ? listKey : null);

  const resetPagination = useCallback(() => {
    setLoading(true);
    setPosts([]);
    setPage(0);
    setHasMore(true);
    setError('');
    setUnknownUsername(null);
    loadingMoreRef.current = false;
    loadedPageRef.current = -1;
    currentFetchRef.current += 1;
    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.scrollTo(0, 0);
    } else {
      window.scrollTo(0, 0);
    }
  }, []);

  // Reset when the search changes
  useEffect(() => {
    if (!router.isReady) return;
    resetPagination();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, router.isReady]);

  useEffect(() => {
    if (!router.isReady || !isSearching) {
      setLoading(false);
      return;
    }

    if (authLoading) return;

    const isFirstLoad = loadedPageRef.current < 0;
    if (!isFirstLoad && page <= loadedPageRef.current) return;

    const isBack = isFirstLoad && takeBackNavigation();
    const cached = isFirstLoad ? getPostList(listKey) : null;
    if (cached) {
      currentFetchRef.current += 1;
      loadedPageRef.current = cached.page;
      loadingMoreRef.current = false;
      setPosts(cached.posts);
      setPage(cached.page);
      setHasMore(cached.hasMore);
      setLoading(false);
      if (isBack) restorePostListScroll(cached.scrollY);
      return;
    }

    let cancelled = false;
    currentFetchRef.current += 1;
    const fetchId = currentFetchRef.current;
    const pageSize = 20;
    const actualPage = loadedPageRef.current + 1;

    const loadPage = async () => {
      loadingMoreRef.current = true;
      if (actualPage === 0) setLoading(true);
      setError('');

      if (fetchId !== currentFetchRef.current) {
        loadingMoreRef.current = false;
        return;
      }

      const { data, error: rpcError } = await supabase.rpc('search_posts', {
        ...toSearchParams(filters),
        page: actualPage,
        page_size: pageSize,
      });

      if (cancelled || fetchId !== currentFetchRef.current) return;

      if (rpcError) {
        setError(rpcError.message ?? String(rpcError));
        if (actualPage === 0) setPosts([]);
        setHasMore(false);
      } else {
        const rawRows = (data ?? []) as Array<PostRow & { rank?: number }>;

        let rows: PostRow[] = rawRows.map(({ rank, ...rest }) => rest as PostRow);

        if (cancelled || fetchId !== currentFetchRef.current) return;

        if (rows.length > 0) {
          rows = (await enrichWithTags(rows)) as PostRow[];
        }

        if (cancelled || fetchId !== currentFetchRef.current) return;

        // Security: drop posts with invalid expressions
        rows = rows.filter((r) => validateExpression(r.expression, r.mode).valid);

        if (actualPage === 0 && terms) {
          supabase
            .from('search_audit')
            .insert({ terms, profile_id: user ? (user as any).id : null })
            .then(({ error }) => {
              if (error) console.warn('[search_audit]', error.message);
            });
        }

        let unknown: string | null = null;
        // A mistyped name is the likely reason for an empty list, and is easy to miss
        // when there are results for the other authors
        if (actualPage === 0 && (rows.length === 0 || filters.by.length > 1)) {
          const usernames = filters.forkOf.startsWith('@')
            ? [...filters.by, filters.forkOf.slice(1)]
            : filters.by;
          unknown = await findUnknownUsername(usernames);
          if (cancelled || fetchId !== currentFetchRef.current) return;
          setUnknownUsername(unknown);
        }

        const newPosts = actualPage === 0 ? rows : [...posts, ...rows];
        setPosts(newPosts);
        // Posts dropped above still count: there can be more after them
        const newHasMore = rawRows.length >= pageSize;
        setHasMore(newHasMore);
        loadedPageRef.current = actualPage;
        // The warning about an unknown name is not kept in memory
        if (!unknown) {
          savePostList(listKey, { posts: newPosts, page: actualPage, hasMore: newHasMore });
        }
      }

      loadingMoreRef.current = false;
      setLoading(false);
    };

    void loadPage();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, page, router.isReady, authLoading, refreshCount]);

  useInfiniteScroll({ hasMore, loadingMoreRef, sentinelRef, setPage });

  const search = (newFilters: SearchFilters, method: 'push' | 'replace') => {
    const query = toSearchQuery(newFilters);
    void router[method](
      { pathname: '/search', query: hasBack ? { ...query, back: '1' } : query },
      { pathname: '/search', query },
    );
  };

  // Filters replace the current address, so that going back leaves the search page
  const updateFilters = (changes: Partial<SearchFilters>) =>
    search({ ...filters, ...changes }, 'replace');

  const handleSubmit = (newFilters: SearchFilters) => {
    const { terms: newTerms } = newFilters;
    if (JSON.stringify(toSearchQuery(newFilters)) === JSON.stringify(toSearchQuery(filters))) {
      if (isSearching) {
        deletePostList(listKey);
        resetPagination();
        setRefreshCount((count) => count + 1);
      }
      return;
    }
    search(newFilters, newTerms === terms ? 'replace' : 'push');
  };

  const clearFilters = () => updateFilters({ ...EMPTY_SEARCH_FILTERS, terms, sort: filters.sort });

  const chips: { label: string; reset: Partial<SearchFilters> }[] = [];
  for (const username of filters.by) {
    chips.push({
      label: `Author: @${username}`,
      reset: { by: filters.by.filter((name) => name !== username) },
    });
  }
  if (filters.forkOf) chips.push({ label: `Fork of: ${forkOfLabel}`, reset: { forkOf: '' } });
  if (filters.from || filters.to) {
    chips.push({
      label: `${filters.from || '…'} to ${filters.to || 'today'}`,
      reset: { period: '', from: '', to: '' },
    });
  } else if (filters.period && filters.period !== 'custom') {
    chips.push({ label: PERIOD_LABELS[filters.period], reset: { period: '' } });
  }
  if (filters.type) {
    chips.push({
      label: filters.type === 'fork' ? 'Forks only' : 'Originals only',
      reset: { type: '' },
    });
  }
  for (const { value, label } of CATEGORY_FILTERS) {
    if (!filters.categories.includes(value)) continue;
    chips.push({
      label,
      reset: { categories: filters.categories.filter((category) => category !== value) },
    });
  }

  for (const { value, label } of MODE_FILTERS) {
    if (!filters.modes.includes(value)) continue;
    chips.push({
      label: `Mode: ${label}`,
      reset: { modes: filters.modes.filter((mode) => mode !== value) },
    });
  }

  const resultCount = `${posts.length} result${posts.length === 1 ? '' : 's'}`;
  const forTerms = terms ? ` for "${terms}"` : '';

  const headTitle = terms ? `Search: ${terms} - BytebeatCloud` : 'Search - BytebeatCloud';

  return (
    <>
      <Head>
        <title>{headTitle}</title>
        <meta name="description" content={`Search results for "${terms}" on BytebeatCloud`} />
      </Head>
      <section>
        {hasBack && (
          <button type="button" className="button ghost" onClick={() => router.back()}>
            ← Back
          </button>
        )}
        <h2>Search</h2>

        <SearchForm
          filters={filters}
          forkOfLabel={forkOfLabel}
          placeholder="Search posts by title or description…"
          autoFocus
          onSubmit={handleSubmit}
        />

        {chips.length > 0 && (
          <div className="search-filter-chips">
            {chips.map(({ label, reset }) => (
              <button
                key={label}
                type="button"
                className="search-filter-chip"
                aria-label={`Remove filter ${label}`}
                onClick={() => updateFilters(reset)}
              >
                {label} ×
              </button>
            ))}
          </div>
        )}

        {isSearching && (
          <>
            {loading && <p className="text-centered">Searching…</p>}
            {error && !loading && <p className="error-message">{error}</p>}
            {!loading && !error && posts.length === 0 && (
              <div className="text-centered">
                <p>
                  {unknownUsername
                    ? `No user named @${unknownUsername}.`
                    : activeFilters > 0
                      ? 'No posts match these filters.'
                      : `No results${forTerms}.`}
                </p>
                {activeFilters > 0 && (
                  <button type="button" className="button secondary" onClick={clearFilters}>
                    Clear filters
                  </button>
                )}
              </div>
            )}
            {!loading && !error && posts.length > 0 && (
              <>
                {unknownUsername && (
                  <p className="error-message">No user named @{unknownUsername}.</p>
                )}
                <div className="search-result-header">
                  <p className="search-result-count">
                    {`${hasMore ? 'Showing ' : ''}${resultCount}${forTerms}`}
                  </p>
                  <select
                    aria-label="Sort by"
                    value={getSort(filters)}
                    onChange={(e) => updateFilters({ sort: e.target.value as SearchSort })}
                  >
                    {terms && <option value="relevance">Most relevant</option>}
                    <option value="newest">Newest</option>
                    <option value="favorites">Most favorites</option>
                  </select>
                </div>
                <PostList posts={posts} currentUserId={userId} highlights={highlights} />
              </>
            )}
            <div ref={sentinelRef} style={{ height: 1 }} data-testid="scroll-sentinel" />
            {hasMore && !loading && posts.length > 0 && (
              <p className="text-centered">Loading more…</p>
            )}
            {!hasMore && !loading && posts.length > 0 && (
              <p className="text-centered">You reached the end!</p>
            )}
          </>
        )}

        {!isSearching && !loading && (
          <p className="text-centered">Enter a search query above or add a filter to find posts.</p>
        )}
      </section>
    </>
  );
}

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../lib/supabaseClient';
import { PostList, type PostHighlight, type PostRow } from '../components/PostList';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';
import { enrichWithTags } from '../utils/tags';
import { validateExpression } from '../utils/expression-validator';
import { highlightTerms } from '../utils/highlight';
import { SearchFiltersPanel } from '../components/SearchFiltersPanel';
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
import { fetchPostLabel, findUnknownUsername } from '../services/searchClient';

const PERIOD_LABELS = { week: 'Past week', month: 'Past month', year: 'Past year' };

export default function SearchPage() {
  const router = useRouter();
  const { user } = useSupabaseAuth();

  // The address holds the state of the search. searchKey only changes with it, unlike router.query.
  const searchKey = JSON.stringify(parseSearchQuery(router.query));
  const filters = useMemo(() => JSON.parse(searchKey) as SearchFilters, [searchKey]);
  const { terms } = filters;
  const isSearching = hasSearchCriteria(filters);
  const activeFilters = countActiveFilters(filters);
  const hasBack = router.query.back === '1';

  const [filtersOpen, setFiltersOpen] = useState(false);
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
  const [highlights, setHighlights] = useState<Record<string, PostHighlight>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [totalLoaded, setTotalLoaded] = useState(0);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const initialLoadDoneRef = useRef(false);
  const currentFetchRef = useRef(0);

  const [inputValue, setInputValue] = useState(terms);

  // Sync input with URL terms
  useEffect(() => {
    setInputValue(terms);
  }, [terms]);

  const resetPagination = useCallback(() => {
    setLoading(true);
    setPosts([]);
    setHighlights({});
    setPage(0);
    setHasMore(true);
    setError('');
    setTotalLoaded(0);
    setUnknownUsername(null);
    loadingMoreRef.current = false;
    initialLoadDoneRef.current = false;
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

    if (page === 0 && initialLoadDoneRef.current && posts.length > 0) {
      return;
    }

    let cancelled = false;
    currentFetchRef.current += 1;
    const fetchId = currentFetchRef.current;
    const pageSize = 20;
    const actualPage = !initialLoadDoneRef.current ? 0 : page;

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

        // Tokenize the query for client-side highlighting (all terms, always complete)
        const termTokens = terms
          .trim()
          .split(/\s+/)
          .filter((t) => t.length > 0);

        // Build highlight map using client-side computation so all terms are always marked
        const newHighlights: Record<string, PostHighlight> = {};
        for (const row of terms ? rawRows : []) {
          newHighlights[row.id] = {
            title: row.title ? highlightTerms(row.title, termTokens) : undefined,
            description: row.description ? highlightTerms(row.description, termTokens) : undefined,
          };
        }

        let rows: PostRow[] = rawRows.map(({ rank, ...rest }) => rest as PostRow);

        if (cancelled || fetchId !== currentFetchRef.current) return;

        if (rows.length > 0) {
          rows = (await enrichWithTags(rows)) as PostRow[];
        }

        if (cancelled || fetchId !== currentFetchRef.current) return;

        // Security: drop posts with invalid expressions
        rows = rows.filter((r) => validateExpression(r.expression).valid);

        if (actualPage === 0 && terms) {
          supabase
            .from('search_audit')
            .insert({ terms, profile_id: user ? (user as any).id : null })
            .then(({ error }) => {
              if (error) console.warn('[search_audit]', error.message);
            });
        }

        // A mistyped name is the likely reason for an empty list
        if (actualPage === 0 && rows.length === 0) {
          const usernames = [filters.by, filters.forkOf]
            .filter((name) => name && name !== forkOfPostId)
            .map((name) => name.replace(/^@/, ''));
          const unknown = await findUnknownUsername(usernames);
          if (cancelled || fetchId !== currentFetchRef.current) return;
          setUnknownUsername(unknown);
        }

        const newPosts = actualPage === 0 ? rows : [...posts, ...rows];
        setPosts(newPosts);
        setHighlights((prev) => (actualPage === 0 ? newHighlights : { ...prev, ...newHighlights }));
        setTotalLoaded(actualPage === 0 ? rows.length : totalLoaded + rows.length);
        setHasMore(rows.length >= pageSize);
        initialLoadDoneRef.current = true;
      }

      loadingMoreRef.current = false;
      setLoading(false);
    };

    void loadPage();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, page, router.isReady]);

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
    search({ ...filters, terms: inputValue.trim(), ...changes }, 'replace');

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = inputValue.trim();
    if (q === terms) {
      if (isSearching) resetPagination();
      return;
    }
    search({ ...filters, terms: q }, 'push');
  };

  const clearFilters = () => updateFilters({ ...EMPTY_SEARCH_FILTERS, terms, sort: filters.sort });

  const chips: { label: string; reset: Partial<SearchFilters> }[] = [];
  if (filters.by) chips.push({ label: `Author: @${filters.by}`, reset: { by: '' } });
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

        <form onSubmit={handleSearch} className="search-form">
          <input
            type="search"
            className="search-input"
            placeholder="Search posts by title or description…"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            autoFocus
          />
          <button type="submit" className="button primary">
            Search
          </button>
          <button
            type="button"
            className="button secondary"
            aria-expanded={filtersOpen}
            aria-controls="search-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            Filters{activeFilters > 0 && ` (${activeFilters})`}
          </button>
        </form>

        {filtersOpen && (
          <SearchFiltersPanel
            id="search-filters"
            filters={filters}
            forkOfLabel={forkOfLabel}
            onChange={updateFilters}
          />
        )}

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
                <PostList
                  posts={posts}
                  currentUserId={user ? (user as any).id : undefined}
                  highlights={highlights}
                />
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

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabaseClient';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { PostList, type PostRow } from '../components/PostList';
import Head from 'next/head';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { enrichWithTags } from '../utils/tags';
import Link from 'next/link';
import { restorePostListScroll, usePostListScroll } from '../hooks/usePostListScroll';
import { canBeListed, selectPostList } from '../services/postExpressions';
import { deletePostList, getPostList, postListKey, savePostList } from '../services/postListCache';
import { POST_LIST_CODE_HEIGHT } from '../constants';
import { useTabState } from '../hooks/useTabState';
import { useRecentMarker } from '../hooks/useRecentMarker';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import { PostDetailView } from '../components/PostDetailView';
import { PlaylistCard } from '../components/PlaylistCard';
import { PlaylistSearchForm } from '../components/PlaylistSearchForm';
import { getPlaylistSummaries, type PlaylistSummary } from '../services/playlistsClient';
import { PullToRefreshIndicator } from '../components/PullToRefreshIndicator';
import { OptionFilter } from '../components/OptionFilter';
import { VotesLeft } from '../components/VotesLeft';
import { SearchForm } from '../components/SearchForm';
import {
  CATEGORY_FILTERS,
  parseCategories,
  toCategoryCondition,
  type CategoryFilterValue,
} from '../model/postCategory';
import {
  EMPTY_SEARCH_FILTERS,
  hasSearchCriteria,
  searchLink,
  type SearchFilters,
} from '../model/searchFilters';

const tabs = ['feed', 'recent', 'random', 'weekly'] as const;
type TabName = (typeof tabs)[number];
const contentTypes = ['posts', 'playlists'] as const;
type ContentType = (typeof contentTypes)[number];

function shuffle<T>(arr: T[]): T[] {
  const newArr = [...arr];

  for (let i = newArr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArr[i], newArr[j]] = [newArr[j], newArr[i]];
  }

  return newArr;
}

export default function ExplorePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useSupabaseAuth();
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [hasActiveChallenge, setHasActiveChallenge] = useState<boolean | null>(null);
  const [weekTheme, setWeekTheme] = useState('');
  const loadedPageRef = useRef(-1);
  // Changes when the visitor asks for a new list: refresh, or shuffle
  const [refreshCount, setRefreshCount] = useState(0);
  const currentFetchRef = useRef(0);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [scrollToComments, setScrollToComments] = useState(false);
  const isDetailOpen = Boolean(selectedPostId);

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(true);
  const [playlistsError, setPlaylistsError] = useState('');
  const [pagePlaylists, setPagePlaylists] = useState(0);
  const [hasMorePlaylists, setHasMorePlaylists] = useState(true);
  const loadingMorePlaylistsRef = useRef(false);
  const playlistsInitialLoadDoneRef = useRef(false);
  const playlistsCurrentFetchRef = useRef(0);

  const resetPagination = useCallback(() => {
    setLoading(true);
    setPosts([]);
    setPage(0);
    setHasMore(true);
    setError('');
    loadingMoreRef.current = false;
    loadedPageRef.current = -1;
    currentFetchRef.current += 1;
    // Scroll to top when switching tabs
    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.scrollTo(0, 0);
    } else {
      window.scrollTo(0, 0);
    }
  }, []);

  const resetPlaylistsPagination = useCallback(() => {
    setPlaylistsLoading(true);
    setPlaylists([]);
    setPagePlaylists(0);
    setHasMorePlaylists(true);
    setPlaylistsError('');
    loadingMorePlaylistsRef.current = false;
    playlistsInitialLoadDoneRef.current = false;
    playlistsCurrentFetchRef.current += 1;
  }, []);

  const [activeTab, setActiveTab] = useTabState(tabs, 'feed', { onTabChange: resetPagination });
  const [contentType, setContentType] = useTabState<ContentType>(contentTypes, 'posts', {
    queryParam: 'type',
    onTabChange: (t) => {
      if (t === 'posts') {
        resetPagination();
      } else {
        setPlaylists([]);
        setPagePlaylists(0);
        setHasMorePlaylists(true);
        setPlaylistsError('');
        loadingMorePlaylistsRef.current = false;
        playlistsInitialLoadDoneRef.current = false;
        playlistsCurrentFetchRef.current += 1;
        const mainEl = document.querySelector('main');
        if (mainEl) {
          mainEl.scrollTo(0, 0);
        } else {
          window.scrollTo(0, 0);
        }
      }
    },
  });

  // The address holds the picked categories, so that a filtered feed can be shared
  const categoryKey = parseCategories(router.query.category).join(',');
  const categories = parseCategories(categoryKey);
  const previousCategoryKeyRef = useRef(categoryKey);

  // Has to stay above the effect that loads the posts, which relies on this reset
  useEffect(() => {
    if (previousCategoryKeyRef.current === categoryKey) return;
    previousCategoryKeyRef.current = categoryKey;
    resetPagination();
  }, [categoryKey, resetPagination]);

  const handleCategoriesChange = (next: CategoryFilterValue[]) => {
    const query = { ...router.query };
    if (next.length > 0) query.category = next.join(',');
    else delete query.category;
    void router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });
  };

  // Also in the address, so that going back from a playlist returns to the results
  const playlistSearch = typeof router.query.q === 'string' ? router.query.q.trim() : '';
  const previousPlaylistSearchRef = useRef(playlistSearch);

  // Has to stay above the effect that loads the playlists, which relies on this reset
  useEffect(() => {
    if (previousPlaylistSearchRef.current === playlistSearch) return;
    previousPlaylistSearchRef.current = playlistSearch;
    resetPlaylistsPagination();
  }, [playlistSearch, resetPlaylistsPagination]);

  const handlePlaylistSearch = (text: string) => {
    const query = { ...router.query };
    if (text) query.q = text;
    else delete query.q;
    void router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });
  };

  // Stable userId that doesn't change during auth loading
  const userId = user ? ((user as any).id as string) : undefined;
  const listKey = postListKey(userId, 'explore', activeTab, categoryKey);
  const takeBackNavigation = usePostListScroll(
    contentType === 'posts' ? listKey : null,
    !isDetailOpen,
  );

  const refreshPosts = useCallback(() => {
    deletePostList(listKey);
    resetPagination();
    setRefreshCount((count) => count + 1);
  }, [listKey, resetPagination]);

  const handleRefresh = useCallback(() => {
    if (contentType === 'posts') {
      refreshPosts();
    } else {
      resetPlaylistsPagination();
    }
  }, [contentType, refreshPosts, resetPlaylistsPagination]);

  const pullToRefreshState = usePullToRefresh({
    onRefresh: handleRefresh,
    enabled:
      !isDetailOpen &&
      !loading &&
      (contentType === 'posts' ? !loadingMoreRef.current : !loadingMorePlaylistsRef.current),
    threshold: 80,
  });
  const postIdFromQuery = typeof router.query.post === 'string' ? router.query.post : null;

  // Save scroll position when opening detail, restore when closing
  const savedScrollRef = useRef<number>(0);

  // Sync selectedPostId with query param
  useEffect(() => {
    if (postIdFromQuery) {
      if (postIdFromQuery !== selectedPostId) {
        // Save scroll before opening detail
        const mainEl = document.querySelector('main');
        savedScrollRef.current = mainEl?.scrollTop ?? window.scrollY;
        setSelectedPostId(postIdFromQuery);
      }
    } else if (selectedPostId) {
      // Closing detail - will restore scroll in next effect
      setSelectedPostId(null);
    }
  }, [postIdFromQuery, selectedPostId]);

  // Restore scroll when detail closes
  const prevDetailOpenRef = useRef(isDetailOpen);
  useEffect(() => {
    const wasOpen = prevDetailOpenRef.current;
    prevDetailOpenRef.current = isDetailOpen;

    // Only restore when transitioning from open to closed
    if (wasOpen && !isDetailOpen) {
      // Use multiple animation frames to ensure DOM is fully updated
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const mainEl = document.querySelector('main');
          if (mainEl) {
            mainEl.scrollTo(0, savedScrollRef.current);
          } else {
            window.scrollTo(0, savedScrollRef.current);
          }
        });
      });
    }
  }, [isDetailOpen]);

  // Check if there's an active weekly challenge on mount
  useEffect(() => {
    let cancelled = false;

    const checkChallenge = async () => {
      const { data } = await supabase.rpc('get_current_week_data');
      if (cancelled) return;
      setHasActiveChallenge(data !== null);
      // The posts of the Weekly tab can come from memory, without their theme
      setWeekTheme((data as any)?.challenge?.theme ?? '');
    };

    void checkChallenge();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Wait for auth, and for the tab given by the address
    if (authLoading || !router.isReady) {
      return;
    }

    const isFirstLoad = loadedPageRef.current < 0;
    if (!isFirstLoad && page <= loadedPageRef.current) {
      return;
    }

    const isBack = isFirstLoad && takeBackNavigation();
    // Random gives other posts on each visit, except when going back to it
    const canUseCache = activeTab !== 'random' || isBack;
    const cached =
      isFirstLoad && contentType === 'posts' && canUseCache ? getPostList(listKey) : null;
    if (cached) {
      currentFetchRef.current += 1;
      loadedPageRef.current = cached.page;
      loadingMoreRef.current = false;

      setPosts(cached.posts);
      setPage(cached.page);
      setHasMore(cached.hasMore);
      setError('');
      setLoading(false);
      if (isDetailOpen) {
        // The list is hidden for now: closing the post will scroll it
        savedScrollRef.current = cached.scrollY;
      } else if (isBack) {
        restorePostListScroll(cached.scrollY);
      }
      return;
    }

    let cancelled = false;
    currentFetchRef.current += 1;
    const fetchId = currentFetchRef.current;
    const pageSize = 20;

    // Force page 0 if this is a fresh load (after reset)
    const actualPage = loadedPageRef.current + 1;
    const from = actualPage * pageSize;
    const to = from + pageSize - 1;

    const loadPage = async () => {
      loadingMoreRef.current = true;
      if (actualPage === 0) {
        setLoading(true);
      }
      setError('');

      // Check if this fetch is still current
      if (fetchId !== currentFetchRef.current) {
        loadingMoreRef.current = false;
        return;
      }

      if (contentType !== 'posts') {
        loadingMoreRef.current = false;
        setLoading(false);
        return;
      }

      // Left out when there is no filter
      const categoryParam = categories.length > 0 ? { categories } : {};

      let data: PostRow[] | null = null;
      let error: any = null;

      if (activeTab === 'weekly') {
        const rpcResult = await supabase.rpc('get_current_week_data');
        const weeklyData = rpcResult.data as any;
        error = rpcResult.error;

        if (!error) {
          setWeekTheme(weeklyData.challenge?.theme ?? '');
        }

        if (!error && weeklyData && Array.isArray(weeklyData.participants)) {
          const ids = weeklyData.participants
            .map((p: any) => p.id as string | null)
            .filter((id: string | null): id is string => !!id);

          if (ids.length > 0) {
            const result = await selectPostList((columns) => {
              const request = supabase.from('posts_with_meta').select(columns).in('id', ids);
              return categories.length > 0 ? request.or(toCategoryCondition(categories)) : request;
            });

            data = shuffle(result.data ?? []) as PostRow[];
            if (result.error) {
              error = result.error;
            }
          } else {
            data = [];
          }

          // Weekly challenge tab is a single page.
          setHasMore(false);
        } else {
          data = [];
          setHasMore(false);
        }
      } else if (activeTab === 'feed') {
        if (user) {
          const rpcResult = await selectPostList((columns) =>
            supabase
              .rpc('get_personalized_feed', {
                viewer_id: (user as any).id,
                page: actualPage,
                ...categoryParam,
              })
              .select(columns),
          );
          data = (rpcResult.data ?? []) as PostRow[];
          error = rpcResult.error;
        } else {
          const rpcResult = await selectPostList((columns) =>
            supabase
              .rpc('get_global_feed', {
                page: actualPage,
                ...categoryParam,
              })
              .select(columns),
          );
          data = (rpcResult.data ?? []) as PostRow[];
          error = rpcResult.error;
        }
      } else if (activeTab === 'recent') {
        const result = await selectPostList((columns) => {
          let request = supabase.from('posts_with_meta').select(columns).eq('is_draft', false);
          if (categories.length > 0) request = request.or(toCategoryCondition(categories));
          return request.order('published_at', { ascending: false }).range(from, to);
        });

        data = (result.data ?? []) as PostRow[];
        error = result.error;
      } else if (activeTab === 'random') {
        const rpcResult = await selectPostList((columns) =>
          supabase
            .rpc('get_random_posts', {
              count: 20,
              ...categoryParam,
            })
            .select(columns),
        );
        data = (rpcResult.data ?? []) as PostRow[];
        error = rpcResult.error;
        setHasMore(false);
      }

      if (cancelled || fetchId !== currentFetchRef.current) return;

      if (error) {
        setError(error.message ?? String(error));
        if (actualPage === 0) {
          setPosts([]);
        }
        setHasMore(false);
      } else {
        let rows = (data ?? []) as PostRow[];

        if (cancelled || fetchId !== currentFetchRef.current) return;

        if (rows.length > 0) {
          rows = (await enrichWithTags(rows)) as PostRow[];
        }

        if (cancelled || fetchId !== currentFetchRef.current) return;

        // Security: drop posts with invalid expressions
        rows = rows.filter(canBeListed);

        const newPosts = actualPage === 0 ? rows : [...posts, ...rows];
        const newHasMore = rows.length >= pageSize;

        setPosts(newPosts);
        setHasMore(newHasMore);
        loadedPageRef.current = actualPage;
        savePostList(listKey, { posts: newPosts, page: actualPage, hasMore: newHasMore });
      }

      loadingMoreRef.current = false;
      setLoading(false);
    };

    void loadPage();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, listKey, authLoading, router.isReady, contentType, refreshCount]);

  useInfiniteScroll({
    hasMore: contentType === 'playlists' ? hasMorePlaylists : hasMore,
    loadingMoreRef: contentType === 'playlists' ? loadingMorePlaylistsRef : loadingMoreRef,
    sentinelRef,
    setPage: contentType === 'playlists' ? setPagePlaylists : setPage,
  });

  useEffect(() => {
    if (contentType !== 'playlists') return;

    if (pagePlaylists === 0 && playlistsInitialLoadDoneRef.current && playlists.length > 0) {
      return;
    }

    let cancelled = false;
    playlistsCurrentFetchRef.current += 1;
    const fetchId = playlistsCurrentFetchRef.current;
    const pageSize = 20;
    const from = pagePlaylists * pageSize;
    const to = from + pageSize - 1;

    const loadPlaylists = async () => {
      loadingMorePlaylistsRef.current = true;
      if (pagePlaylists === 0) setPlaylistsLoading(true);
      setPlaylistsError('');

      const rows = await getPlaylistSummaries({
        nonEmpty: true,
        search: playlistSearch,
        range: [from, to],
      });

      if (cancelled || fetchId !== playlistsCurrentFetchRef.current) return;

      if (!rows) {
        setPlaylistsError('Unable to load playlists.');
        if (pagePlaylists === 0) setPlaylists([]);
        setHasMorePlaylists(false);
      } else {
        const newRows = pagePlaylists === 0 ? rows : [...playlists, ...rows];
        const newHasMore = rows.length >= pageSize;
        setPlaylists(newRows);
        setHasMorePlaylists(newHasMore);
        playlistsInitialLoadDoneRef.current = true;
      }

      loadingMorePlaylistsRef.current = false;
      setPlaylistsLoading(false);
    };

    void loadPlaylists();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentType, pagePlaylists, playlistSearch]);

  const handleTabClick = (tab: TabName) => {
    setActiveTab(tab);
  };

  const isRecentShown =
    contentType === 'posts' && activeTab === 'recent' && !isDetailOpen && !loading && !error;
  const recentMarker = useRecentMarker(isRecentShown ? posts : null, categories.length > 0);

  // Get available tabs based on whether there's an active challenge
  const availableTabs = hasActiveChallenge ? tabs : tabs.filter((t) => t !== 'weekly');

  // Handle swipe gestures to switch tabs
  const handleSwipeLeft = () => {
    if (contentType !== 'posts') return;
    const currentIndex = (availableTabs as readonly TabName[]).indexOf(activeTab);
    if (currentIndex < availableTabs.length - 1 && currentIndex !== -1) {
      const nextTab = availableTabs[currentIndex + 1];
      setActiveTab(nextTab as TabName);
    }
  };

  const handleSwipeRight = () => {
    if (contentType !== 'posts') return;
    const currentIndex = (availableTabs as readonly TabName[]).indexOf(activeTab);
    if (currentIndex > 0) {
      const prevTab = availableTabs[currentIndex - 1];
      setActiveTab(prevTab as TabName);
    }
  };

  const handleSearch = (filters: SearchFilters) => {
    if (!hasSearchCriteria(filters)) return;
    const { href, as } = searchLink(filters);
    void router.push(href, as);
  };

  const swipeState = useSwipeGesture({
    onSwipeLeft: handleSwipeLeft,
    onSwipeRight: handleSwipeRight,
    threshold: 100,
    enabled: !isDetailOpen && contentType === 'posts',
  });

  const handlePostClick = (post: PostRow) => {
    setScrollToComments(false);
    const nextQuery = { ...router.query, post: post.id };
    void router.push(
      {
        pathname: router.pathname,
        query: nextQuery,
      },
      undefined,
      { shallow: true },
    );
  };

  const handleCommentClick = (post: PostRow) => {
    setScrollToComments(true);
    const nextQuery = { ...router.query, post: post.id };
    void router.push(
      {
        pathname: router.pathname,
        query: nextQuery,
      },
      undefined,
      { shallow: true },
    );
  };

  return (
    <>
      <Head>
        <title>Explore - BytebeatCloud</title>
        <meta name="description" content="Explore bytebeat creations on BytebeatCloud" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="Explore - BytebeatCloud" />
        <meta property="og:description" content="Explore bytebeat creations on BytebeatCloud" />
        <meta
          property="og:image"
          content={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/og/default`}
        />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <PullToRefreshIndicator pullState={pullToRefreshState} threshold={80} />
      <section style={{ display: isDetailOpen ? 'none' : undefined }}>
        <h2>Explore</h2>

        <p>
          Explore{' '}
          <select
            value={contentType}
            onChange={(e) => setContentType(e.target.value as ContentType)}
          >
            <option value="posts">posts</option>
            <option value="playlists">playlists</option>
          </select>
        </p>

        {contentType === 'posts' ? (
          <SearchForm
            filters={EMPTY_SEARCH_FILTERS}
            placeholder="Search posts…"
            onSubmit={handleSearch}
          />
        ) : (
          <PlaylistSearchForm value={playlistSearch} onSubmit={handlePlaylistSearch} />
        )}

        {contentType === 'posts' ? (
          <div style={{ overflowX: 'hidden' }}>
            <div className="tab-header">
              <span
                className={`tab-button ${activeTab === 'feed' ? 'active' : ''}`}
                onClick={() => handleTabClick('feed')}
              >
                Feed
              </span>
              <span
                className={`tab-button ${activeTab === 'recent' ? 'active' : ''}`}
                onClick={() => handleTabClick('recent')}
              >
                Recent
              </span>
              <span
                className={`tab-button ${activeTab === 'random' ? 'active' : ''}`}
                onClick={() => handleTabClick('random')}
              >
                Random
              </span>
              {hasActiveChallenge && (
                <span
                  className={`tab-button ${activeTab === 'weekly' ? 'active' : ''}`}
                  onClick={() => handleTabClick('weekly')}
                >
                  Weekly Challenge
                </span>
              )}
            </div>
            <OptionFilter
              label="Categories"
              options={CATEGORY_FILTERS}
              value={categories}
              onChange={handleCategoriesChange}
            />
            {activeTab === 'random' && (
              <div className="flex-row align-items-center gap-8 mt-10 mb-10">
                <span className="secondary-text smaller">20 random posts</span>
                <button className="button small secondary" onClick={refreshPosts}>
                  Shuffle
                </button>
              </div>
            )}
            {activeTab === 'weekly' && (
              <div className="info-panel">
                <div>
                  This tab shows the participants for the{' '}
                  <Link href={'/about-weekly'}>Bytebeat of the Week challenge</Link>.
                </div>
                {weekTheme && <div>This week&apos;s theme is &quot;{weekTheme}&quot;</div>}
                <VotesLeft />
              </div>
            )}
            {loading && <p className="text-centered">Loading posts…</p>}
            {error && !loading && <p className="error-message">{error}</p>}
            {!loading && !error && posts.length === 0 && (
              <p className="text-centered">
                {categories.length > 0 ? (
                  <span>No posts in this selection yet.</span>
                ) : activeTab === 'weekly' ? (
                  <span>
                    No submission yet.{' '}
                    <Link href={'/create?weekly'}>Participate this week&#39;s challenge!</Link>
                  </span>
                ) : (
                  <span>
                    No posts yet. Create something on the <Link href={'/create'}>Create</Link> page!
                  </span>
                )}
              </p>
            )}
            {!loading && !error && posts.length > 0 && (
              <div
                style={{
                  transform: `translateX(${swipeState.translateX}px)`,
                  transition: swipeState.isDragging ? 'none' : 'transform 0.3s ease-out',
                }}
              >
                <PostList
                  posts={posts}
                  currentUserId={user ? (user as any).id : undefined}
                  onPostClick={handlePostClick}
                  onCommentClick={handleCommentClick}
                  postMaxHeight={POST_LIST_CODE_HEIGHT}
                  marker={recentMarker}
                />
              </div>
            )}
            <div ref={sentinelRef} style={{ height: 1 }} data-testid="scroll-sentinel" />
            {hasMore && !loading && posts.length > 0 && (
              <p className="text-centered">Loading more…</p>
            )}
            {!hasMore && !loading && posts.length > 0 && activeTab !== 'random' && (
              <p className="text-centered">You reached the end!</p>
            )}
          </div>
        ) : (
          <>
            {playlistsLoading && <p className="text-centered">Loading playlists…</p>}
            {playlistsError && !playlistsLoading && (
              <p className="error-message">{playlistsError}</p>
            )}
            {!playlistsLoading && !playlistsError && playlists.length === 0 && (
              <p className="text-centered">
                {playlistSearch ? `No playlists match “${playlistSearch}”.` : 'No playlists yet.'}
              </p>
            )}
            {!playlistsLoading && !playlistsError && playlists.length > 0 && (
              <div className="playlists-section mt-30">
                <ul>
                  {playlists.map((pl) => (
                    <PlaylistCard
                      key={pl.id}
                      playlist={pl}
                      searchTerms={playlistSearch.split(/\s+/)}
                    />
                  ))}
                </ul>
              </div>
            )}
            <div ref={sentinelRef} style={{ height: 1 }} data-testid="scroll-sentinel" />
            {hasMorePlaylists && !playlistsLoading && playlists.length > 0 && (
              <p className="text-centered">Loading more…</p>
            )}
            {!hasMorePlaylists && !playlistsLoading && playlists.length > 0 && (
              <p className="text-centered">You reached the end!</p>
            )}
          </>
        )}
      </section>
      {isDetailOpen && (
        <PostDetailView postId={selectedPostId!} scrollToComments={scrollToComments} />
      )}
    </>
  );
}

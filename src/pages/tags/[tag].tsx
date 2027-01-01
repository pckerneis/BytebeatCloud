import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { supabase } from '../../lib/supabaseClient';
import { PostList, type PostRow } from '../../components/PostList';
import { useSupabaseAuth } from '../../hooks/useSupabaseAuth';
import { useInfiniteScroll } from '../../hooks/useInfiniteScroll';
import { enrichWithTags } from '../../utils/tags';
import { POST_LIST_CODE_HEIGHT } from '../../constants';
import { useTabState } from '../../hooks/useTabState';
import { useSwipeGesture } from '../../hooks/useSwipeGesture';
import { restorePostListScroll, usePostListScroll } from '../../hooks/usePostListScroll';
import { canBeListed, selectPostList } from '../../services/postExpressions';
import { getPostList, postListKey, savePostList } from '../../services/postListCache';

const tabs = ['recent', 'trending'] as const;
type TabName = (typeof tabs)[number];

export default function TagPage() {
  const router = useRouter();
  const { tag } = router.query;
  const { user, loading: authLoading } = useSupabaseAuth();
  const userId = user ? ((user as any).id as string) : undefined;

  const [normalizedTag, setNormalizedTag] = useState<string | null>(null);
  const [displayTag, setDisplayTag] = useState<string | null>(null);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadedPageRef = useRef(-1);

  const resetPagination = useCallback(() => {
    loadedPageRef.current = -1;
    setPosts([]);
    setPage(0);
    setHasMore(true);
  }, []);

  const [activeTab, setActiveTab] = useTabState(tabs, 'recent', { onTabChange: resetPagination });

  const slug = typeof tag === 'string' ? tag.toLowerCase() : null;
  const listKey = slug && !authLoading ? postListKey(userId, 'tag', slug, activeTab) : null;
  const takeBackNavigation = usePostListScroll(listKey);

  // Reset pagination when tag changes
  useEffect(() => {
    resetPagination();
  }, [tag, resetPagination]);

  useEffect(() => {
    if (!slug || !listKey || page <= loadedPageRef.current) return;

    const isFirstLoad = loadedPageRef.current < 0;
    const isBack = isFirstLoad && takeBackNavigation();
    const cached = isFirstLoad ? getPostList(listKey) : null;
    if (cached) {
      loadedPageRef.current = cached.page;
      loadingMoreRef.current = false;

      setNormalizedTag(slug);
      setPosts(cached.posts);
      setPage(cached.page);
      setHasMore(cached.hasMore);
      setError('');
      setLoading(false);
      if (isBack) restorePostListScroll(cached.scrollY);
      return;
    }

    let cancelled = false;
    const pageSize = 20;
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const loadPage = async () => {
      loadingMoreRef.current = true;
      if (page === 0) {
        setLoading(true);
      }
      setError('');

      setNormalizedTag(slug);

      // 1) Resolve the tag row
      const { data: tagRow, error: tagError } = await supabase
        .from('tags')
        .select('id, name')
        .eq('name', slug)
        .maybeSingle();

      if (cancelled) return;

      if (tagError || !tagRow) {
        setError('No posts found for this tag.');
        if (page === 0) setPosts([]);
        setHasMore(false);
        loadingMoreRef.current = false;
        setLoading(false);
        return;
      }

      setDisplayTag(tagRow.name as string);

      // 2) All post IDs for this tag
      const { data: postTagRows, error: postTagError } = await supabase
        .from('post_tags')
        .select('post_id')
        .eq('tag_id', tagRow.id);

      if (cancelled) return;

      if (postTagError) {
        setError('Unable to load posts for this tag.');
        if (page === 0) setPosts([]);
        setHasMore(false);
        loadingMoreRef.current = false;
        setLoading(false);
        return;
      }

      const postIds = (postTagRows ?? []).map((row: any) => row.post_id as string);
      if (postIds.length === 0) {
        if (page === 0) setPosts([]);
        setHasMore(false);
        loadingMoreRef.current = false;
        setLoading(false);
        return;
      }

      // 3) Load posts for current tab
      let result;
      if (activeTab === 'recent') {
        result = await selectPostList((columns) =>
          supabase
            .from('posts_with_meta')
            .select(columns)
            .in('id', postIds)
            .eq('is_draft', false)
            .order('created_at', { ascending: false })
            .range(from, to),
        );
      } else {
        // trending within this tag
        result = await selectPostList((columns) =>
          supabase
            .from('posts_with_meta')
            .select(columns)
            .in('id', postIds)
            .eq('is_draft', false)
            .order('favorites_count', { ascending: false })
            .order('created_at', { ascending: false })
            .range(from, to),
        );
      }

      if (cancelled) return;

      if (result.error) {
        setError(result.error.message ?? String(result.error));
        if (page === 0) setPosts([]);
        setHasMore(false);
      } else {
        let rows = (result.data ?? []) as PostRow[];

        if (rows.length > 0) {
          rows = (await enrichWithTags(rows)) as PostRow[];
        }

        // Security: drop posts with invalid expressions
        rows = rows.filter(canBeListed);

        if (cancelled) return;

        const newPosts = page === 0 ? rows : [...posts, ...rows];
        const newHasMore = rows.length >= pageSize;
        loadedPageRef.current = page;
        setPosts(newPosts);
        setHasMore(newHasMore);
        savePostList(listKey, { posts: newPosts, page, hasMore: newHasMore });
      }

      loadingMoreRef.current = false;
      setLoading(false);
    };

    void loadPage();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, page]);

  useInfiniteScroll({ hasMore, loadingMoreRef, sentinelRef, setPage });

  const handleTabClick = (tab: TabName) => {
    setActiveTab(tab);
  };

  // Handle swipe gestures to switch tabs
  const handleSwipeLeft = () => {
    const currentIndex = tabs.indexOf(activeTab);
    if (currentIndex < tabs.length - 1) {
      const nextTab = tabs[currentIndex + 1];
      setActiveTab(nextTab as TabName);
    }
  };

  const handleSwipeRight = () => {
    const currentIndex = tabs.indexOf(activeTab);
    if (currentIndex > 0) {
      const prevTab = tabs[currentIndex - 1];
      setActiveTab(prevTab as TabName);
    }
  };

  const swipeState = useSwipeGesture({
    onSwipeLeft: handleSwipeLeft,
    onSwipeRight: handleSwipeRight,
    threshold: 100,
    enabled: true,
  });

  const titleTag = displayTag ?? normalizedTag ?? '';

  return (
    <>
      <Head>
        <title>{titleTag ? `#${titleTag} - BytebeatCloud` : 'Tag - BytebeatCloud'}</title>
        <meta name="description" content={`Bytebeats tagged #${titleTag} on BytebeatCloud`} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={`#${titleTag} - BytebeatCloud`} />
        <meta
          property="og:description"
          content={`Bytebeats tagged #${titleTag} on BytebeatCloud`}
        />
        <meta
          property="og:image"
          content={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/og/tag/${encodeURIComponent(titleTag)}`}
        />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <section>
        <h2>{titleTag ? `#${titleTag}` : 'Tag'}</h2>

        <div style={{ overflowX: 'hidden' }}>
          <div className="tab-header">
            <span
              className={`tab-button ${activeTab === 'recent' ? 'active' : ''}`}
              onClick={() => handleTabClick('recent')}
            >
              Recent
            </span>
            <span
              className={`tab-button ${activeTab === 'trending' ? 'active' : ''}`}
              onClick={() => handleTabClick('trending')}
            >
              Trending
            </span>
          </div>

          {loading && <p className="text-centered">Loading posts…</p>}
          {error && !loading && <p className="error-message">{error}</p>}

          {!loading && !error && posts.length === 0 && (
            <p className="text-centered">No posts found for this tag.</p>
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
                currentUserId={userId}
                codeMaxHeight={POST_LIST_CODE_HEIGHT}
              />
            </div>
          )}

          <div ref={sentinelRef} style={{ height: 1 }} data-testid="scroll-sentinel" />
          {hasMore && !loading && posts.length > 0 && (
            <p className="text-centered">Loading more…</p>
          )}

          {!hasMore && !loading && posts.length > 0 && (
            <p className="text-centered">You reached the end!</p>
          )}
        </div>
      </section>
    </>
  );
}

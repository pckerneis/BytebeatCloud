import Link from 'next/link';
import { useRouter } from 'next/router';
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { useCurrentWeeklyChallenge } from '../hooks/useCurrentWeeklyChallenge';
import { favoritePost, unfavoritePost, getFavoritedByUsers } from '../services/favoritesClient';
import { VoteButton } from './VoteButton';
import { PostExpressionPlayer } from './PostExpressionPlayer';
import {
  TextmodePlayer,
  TEXTMODE_DEFAULT_MAX_HEIGHT,
  getTextmodeAspectRatio,
} from './TextmodePlayer';
import { usePlayerStore } from '../hooks/usePlayerStore';
import { formatMode, formatSampleRate, ModeOption } from '../model/expression';
import type { LicenseOption } from '../model/postEditor';
import { getCategoryLabel, type PostCategory } from '../model/postCategory';
import { searchLink } from '../model/searchFilters';
import { toTextmodeProgram, type TextmodeProgram } from '../model/textmode';
import { formatRelativeTime } from '../utils/time';
import { loadExpressionToPlay } from '../services/postExpressions';
import { formatPostTitle, formatPostByAuthor } from '../utils/post-format';
import { HighlightedText } from './HighlightedText';

export interface PostRow {
  id: string;
  title: string;
  description?: string | null;
  /** Only the beginning of the code when expression_truncated is set */
  expression: string;
  expression_truncated?: boolean;
  is_draft?: boolean;
  sample_rate: number;
  mode: ModeOption;
  created_at: string;
  published_at?: string | null;
  profile_id?: string;
  author_username?: string | null;
  origin_title?: string | null;
  origin_username?: string | null;
  favorites_count?: number;
  favorited_by_current_user?: boolean;
  comments_count?: number;
  fork_of_post_id?: string | null;
  is_fork?: boolean;
  tags?: string[];
  is_weekly_winner?: boolean;
  license?: LicenseOption;
  auto_skip_duration?: number | null;
  textmode_program?: TextmodeProgram | null;
  category?: PostCategory | null;
}

export interface PostHighlight {
  title?: string;
  description?: string;
}

/** A line of text between two posts */
export interface PostListMarker {
  /** Index of the post that follows it */
  index: number;
  text: string;
}

interface PostListProps {
  posts: PostRow[];
  currentUserId?: string;
  skipMinification?: boolean;
  onPostClick?: (post: PostRow) => void;
  onCommentClick?: (post: PostRow) => void;
  highlights?: Record<string, PostHighlight>;
  postMaxHeight?: number;
  /** Same as postMaxHeight, for code only */
  codeMaxHeight?: number;
  variant?: 'feed' | 'detail';
  marker?: PostListMarker;
}

function useLazyVisibility(rootMargin = '300px 0px') {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(true);
  const [placeholderHeight, setPlaceholderHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
        } else {
          const h = el.offsetHeight;
          if (h > 0) setPlaceholderHeight(h);
          setIsVisible(false);
        }
      },
      { rootMargin },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin]);

  return { wrapperRef, isVisible, placeholderHeight };
}

function createLazyPlayer<P extends { height?: number }>(
  Component: React.ComponentType<P>,
  getWrapperStyle: (props: P, measuredHeight: number | null) => React.CSSProperties,
) {
  return function LazyPlayer(props: P) {
    const { wrapperRef, isVisible, placeholderHeight } = useLazyVisibility();

    // The sizing is applied to the wrapper whether or not the real player is
    // mounted (as a min-height, not a fixed height, so a taller player can
    // still grow past it). That also covers the render right after mount:
    // PostExpressionPlayer's editor loads via next/dynamic with no loading
    // fallback, so it renders nothing for a tick before its chunk resolves.
    // Without a floor here, that tick collapses the item's height and shifts
    // everything around it while scrolling.
    return (
      <div ref={wrapperRef} style={getWrapperStyle(props, placeholderHeight)}>
        {isVisible && <Component {...props} />}
      </div>
    );
  };
}

const LazyPostExpressionPlayer = createLazyPlayer(
  PostExpressionPlayer,
  (props, measuredHeight) => ({
    minHeight:
      measuredHeight !== null
        ? props.height !== undefined
          ? Math.min(measuredHeight, props.height)
          : measuredHeight
        : undefined,
  }),
);

// Height is derived from the same aspect-ratio/max-height formula the live
// player uses, rather than a snapshot of its last rendered height, so the
// placeholder is always pixel-identical to the mounted player. That keeps
// mount/unmount cycles from shifting page height (and jittering scroll
// position) while scrolling.
const LazyTextmodePlayer = createLazyPlayer(TextmodePlayer, (props) => ({
  aspectRatio: getTextmodeAspectRatio(props.program),
  maxHeight: props.height ?? TEXTMODE_DEFAULT_MAX_HEIGHT,
}));

function getLengthCategoryChip(expression: string): string | null {
  const len = new TextEncoder().encode(expression).length;
  if (len < 16) return '<16B';
  if (len < 32) return '<32B';
  if (len < 64) return '<64B';
  if (len < 128) return '<128B';
  if (len < 256) return '<256B';
  if (len < 512) return '<512B';
  if (len < 1024) return '<1KiB';
  return null;
}

export function PostList({
  posts,
  currentUserId,
  skipMinification,
  onPostClick,
  onCommentClick,
  highlights,
  postMaxHeight,
  codeMaxHeight = postMaxHeight,
  variant = 'feed',
  marker,
}: Readonly<PostListProps>) {
  const { toggle, stop, isPlaying } = useBytebeatPlayer();
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [favoriteState, setFavoriteState] = useState<
    Record<string, { count: number; favorited: boolean }>
  >({});
  const { user } = useSupabaseAuth();
  const router = useRouter();
  // From the Explore page, the link of a category stays on the same tab
  const exploreTab =
    router.pathname === '/explore' && router.query.tab ? { tab: router.query.tab } : {};
  const { tag: currentWeekTag } = useCurrentWeeklyChallenge();
  const {
    setPlaylist,
    setCurrentPostById,
    currentPost,
    updateFavoriteStateForPost,
    setCurrentUserId,
    startPlayTracking,
    stopPlayTracking,
  } = usePlayerStore();
  const [favoritePending, setFavoritePending] = useState<Record<string, boolean>>({});
  const [toTopVisible, setToTopVisible] = useState(false);
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [favoritesTooltip, setFavoritesTooltip] = useState<{
    postId: string;
    usernames: string[];
    x: number;
    y: number;
  } | null>(null);
  const [favoritesCache, setFavoritesCache] = useState<Record<string, string[]>>({});
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    if (currentPost && posts.some((p) => p.id === currentPost.id)) {
      setActivePostId(currentPost.id);
    } else if (!currentPost) {
      setActivePostId(null);
    }
  }, [currentPost, posts]);

  useEffect(() => {
    setCurrentUserId(currentUserId ?? null);
  }, [currentUserId, setCurrentUserId]);

  // Keep the visible row for the currently playing post in sync with
  // the global player store's favorite state (used by the footer).
  useEffect(() => {
    if (!currentPost) return;

    const matchingPost = posts.find((p) => p.id === currentPost.id);
    if (!matchingPost) return;

    setFavoriteState((prev) => {
      const prevEntry = prev[currentPost.id];
      const count =
        currentPost.favorites_count ?? prevEntry?.count ?? matchingPost.favorites_count ?? 0;

      return {
        ...prev,
        [currentPost.id]: {
          count,
          favorited: !!currentPost.favorited_by_current_user,
        },
      };
    });
  }, [currentPost, posts]);

  const handleExpressionClick = async (post: PostRow) => {
    // Clicking the active post stops playback
    if (isPlaying && activePostId === post.id) {
      stopPlayTracking();
      await stop();
      setActivePostId(null);
      setCurrentPostById(null);
      return;
    }

    // Ensure any existing playback is fully stopped before starting a new one
    stopPlayTracking();
    const loadingExpression = loadExpressionToPlay(post);
    await stop();

    const expression = await loadingExpression;
    if (expression === null) return;

    const sr = post.sample_rate;

    const started = await toggle(expression, post.mode, sr);
    setActivePostId(post.id);
    const postsWithFavoriteState = posts.map((p) => {
      const local = favoriteState[p.id];
      if (!local) return p;
      return { ...p, favorites_count: local.count, favorited_by_current_user: local.favorited };
    });
    setPlaylist(postsWithFavoriteState, post.id);
    setCurrentPostById(post.id);
    if (started) {
      startPlayTracking(post.id);
    }
  };

  const handleFavoriteClick = async (post: PostRow) => {
    if (favoritePending[post.id]) {
      return;
    }

    // The page knows the viewer before this list has read the session itself
    const userId = ((user as any)?.id as string | undefined) ?? currentUserId;
    if (!userId) {
      await router.push('/login');
      return;
    }

    const current = favoriteState[post.id];
    const baseCount = post.favorites_count ?? 0;
    const currentCount = current ? current.count : baseCount;
    const isCurrentlyFavorited =
      current?.favorited !== undefined ? current.favorited : !!post.favorited_by_current_user;

    setFavoritePending((prev) => ({ ...prev, [post.id]: true }));

    try {
      if (!isCurrentlyFavorited) {
        const { error } = await favoritePost(userId, post.id);

        if (error) {
          console.warn('Error favoriting post', error.message);
          return;
        }

        const nextCount = currentCount + 1;

        setFavoriteState((prev) => ({
          ...prev,
          [post.id]: { count: nextCount, favorited: true },
        }));

        // Also update the global player store so the footer stays in sync
        // when this post is the one currently being played.
        updateFavoriteStateForPost(post.id, true, nextCount);
      } else {
        const { error: deleteError } = await unfavoritePost(userId, post.id);

        if (deleteError) {
          console.warn('Error removing favorite', deleteError.message);
          return;
        }

        const nextCount = Math.max(0, currentCount - 1);

        setFavoriteState((prev) => ({
          ...prev,
          [post.id]: { count: nextCount, favorited: false },
        }));

        // Mirror the change into the global player store.
        updateFavoriteStateForPost(post.id, false, nextCount);
      }
    } finally {
      setFavoritePending((prev) => ({ ...prev, [post.id]: false }));
    }
  };

  const handleFavoriteMouseEnter = async (
    post: PostRow,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    const count = favoriteState[post.id]?.count ?? post.favorites_count ?? 0;
    if (count === 0) return;

    const rect = event.currentTarget.getBoundingClientRect();

    if (favoritesCache[post.id]) {
      setFavoritesTooltip({
        postId: post.id,
        usernames: favoritesCache[post.id],
        x: rect.left + rect.width / 2,
        y: rect.top,
      });
      return;
    }

    const users = await getFavoritedByUsers(post.id);
    const usernames = users.map((u) => u.username);
    setFavoritesCache((prev) => ({ ...prev, [post.id]: usernames }));
    setFavoritesTooltip({
      postId: post.id,
      usernames,
      x: rect.left + rect.width / 2,
      y: rect.top,
    });
  };

  const handleFavoriteMouseLeave = () => {
    setFavoritesTooltip(null);
  };

  const handleFavoriteTouchStart = (post: PostRow, event: React.TouchEvent<HTMLButtonElement>) => {
    const count = favoriteState[post.id]?.count ?? post.favorites_count ?? 0;
    if (count === 0) return;

    const rect = event.currentTarget.getBoundingClientRect();

    longPressTimerRef.current = setTimeout(async () => {
      if (favoritesCache[post.id]) {
        setFavoritesTooltip({
          postId: post.id,
          usernames: favoritesCache[post.id],
          x: rect.left + rect.width / 2,
          y: rect.top,
        });
        return;
      }

      const users = await getFavoritedByUsers(post.id);
      const usernames = users.map((u) => u.username);
      setFavoritesCache((prev) => ({ ...prev, [post.id]: usernames }));
      setFavoritesTooltip({
        postId: post.id,
        usernames,
        x: rect.left + rect.width / 2,
        y: rect.top,
      });
    }, 500);
  };

  const handleFavoriteTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setFavoritesTooltip(null);
  };

  useEffect(() => {
    const onScroll = () => {
      const postListEl = document.querySelector('.post-list');
      setToTopVisible(
        posts.length > 1 && (postListEl ? postListEl?.getBoundingClientRect().y < -1000 : false),
      );
    };

    const main = document.querySelector('main');
    main?.addEventListener('scroll', onScroll);

    return () => main?.removeEventListener('scroll', onScroll);
  }, [posts.length, toTopVisible]);

  const handleToTopClick = () => {
    const main = document.querySelector('main');

    if (main) {
      main.scrollTo({
        top: 0,
      });
    }
  };

  const backToTopButton = (
    <button
      className={`back-to-top-button button primary${toTopVisible ? ' visible' : ''}`}
      onClick={handleToTopClick}
    >
      ↑ Back to top
    </button>
  );

  return (
    <>
      <ul className="post-list">
        {posts.map((post, index) => {
          const username = post.author_username ?? null;
          const created = formatRelativeTime(post.created_at);
          const createdTitle = new Date(post.created_at).toLocaleString();
          const isActive = isPlaying && activePostId === post.id;
          const textmodeProgram = toTextmodeProgram(post.textmode_program);
          const canEdit = Boolean(
            currentUserId && post.profile_id && post.profile_id === currentUserId,
          );
          const favorite = favoriteState[post.id];
          const favoriteCount = favorite ? favorite.count : post.favorites_count ?? 0;
          const isFavorited =
            favorite?.favorited !== undefined
              ? favorite.favorited
              : !!post.favorited_by_current_user;
          const isFavoritePending = favoritePending[post.id];
          const commentsCount = post.comments_count ?? 0;
          const lengthCategory = getLengthCategoryChip(post.expression);
          const sortedTags = post.tags?.sort((a, b) => a.localeCompare(b));
          const highlight = highlights?.[post.id];

          return (
            <Fragment key={post.id}>
              {marker?.index === index && <li className="post-list-marker">{marker.text}</li>}
              <li className={`post-item ${isActive ? 'playing' : ''}`}>
                <div className="post-header">
                  <div className="post-meta">
                    {username ? (
                      <Link href={`/u/${username}`} className="username">
                        @{username}
                      </Link>
                    ) : (
                      <span className="username">@unknown</span>
                    )}
                  </div>
                  <h3>
                    {onPostClick ? (
                      <a
                        className="post-title"
                        href={`/post/${post.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onPostClick(post);
                        }}
                      >
                        {highlight?.title ? (
                          <HighlightedText text={highlight.title} />
                        ) : (
                          formatPostTitle(post.title)
                        )}
                      </a>
                    ) : (
                      <Link className="post-title" href={`/post/${post.id}`}>
                        {highlight?.title ? (
                          <HighlightedText text={highlight.title} />
                        ) : (
                          formatPostTitle(post.title)
                        )}
                      </Link>
                    )}
                  </h3>
                  {highlight?.description && (
                    <p className="search-description-snippet">
                      <HighlightedText text={highlight.description} />
                    </p>
                  )}
                  {(post.fork_of_post_id || post.is_fork) && (
                    <div className="forked-from">
                      {post.origin_title || post.origin_username ? (
                        <Link href={`/post/${post.fork_of_post_id}`} className="fork-link">
                          {`Forked from ${formatPostByAuthor(post.origin_title, post.origin_username)}`}
                        </Link>
                      ) : post.is_fork ? (
                        <span>Forked from (deleted)</span>
                      ) : null}
                    </div>
                  )}
                  <div className="flex-row">
                    <div className="chips">
                      {post.is_weekly_winner && (
                        <Link href="/weekly-hall-of-fame" className="chip top-pick-badge">
                          Top Pick
                        </Link>
                      )}
                      {post.is_draft && <span className="chip draft-badge">Draft</span>}
                      {post.category && (
                        <Link
                          href={{
                            pathname: '/explore',
                            query: { ...exploreTab, category: post.category },
                          }}
                          className="chip category-chip"
                        >
                          {getCategoryLabel(post.category)}
                        </Link>
                      )}
                      <Link
                        {...searchLink({ modes: [post.mode] })}
                        className="chip mode"
                        title="Search posts in this mode"
                      >
                        {formatMode(post.mode)}
                      </Link>
                      <span className="chip sample-rate">{formatSampleRate(post.sample_rate)}</span>
                      {lengthCategory && <span className="chip length-chip">{lengthCategory}</span>}
                      {sortedTags &&
                        sortedTags.length > 0 &&
                        sortedTags.map((tag) => {
                          const isCurrentWeekTag = Boolean(
                            currentWeekTag && tag === currentWeekTag,
                          );
                          const href = isCurrentWeekTag ? '/explore?tab=weekly' : `/tags/${tag}`;
                          const className = `chip tag-chip${isCurrentWeekTag ? ' weekly-tag-chip' : ''}`;

                          return (
                            <Link key={tag} href={href} className={className}>
                              #{tag}
                            </Link>
                          );
                        })}
                    </div>
                    <span className="created" title={createdTitle}>
                      {created}
                    </span>
                  </div>
                </div>
                {textmodeProgram && (
                  <LazyTextmodePlayer
                    program={textmodeProgram}
                    isActive={isActive}
                    onTogglePlay={() => handleExpressionClick(post)}
                    height={postMaxHeight}
                  />
                )}
                {(variant === 'detail' || !textmodeProgram) && (
                  <LazyPostExpressionPlayer
                    expression={post.expression}
                    mode={post.mode}
                    truncatedPostId={post.expression_truncated ? post.id : undefined}
                    isActive={isActive}
                    onTogglePlay={() => handleExpressionClick(post)}
                    disableCopy={post.license === 'all-rights-reserved'}
                    skipMinification={skipMinification}
                    height={codeMaxHeight}
                  />
                )}
                <div className="post-actions">
                  <button
                    type="button"
                    className={`favorite-button${isFavorited ? ' favorited' : ''}${
                      isFavoritePending ? ' pending' : ''
                    }`}
                    onClick={() => void handleFavoriteClick(post)}
                    onMouseEnter={(e) => void handleFavoriteMouseEnter(post, e)}
                    onMouseLeave={handleFavoriteMouseLeave}
                    onTouchStart={(e) => handleFavoriteTouchStart(post, e)}
                    onTouchEnd={handleFavoriteTouchEnd}
                    disabled={isFavoritePending}
                    aria-label="Favorite"
                  >
                    <svg
                      className="heart-icon"
                      width="64"
                      height="64"
                      viewBox="0 0 64 64"
                      fill="currentColor"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path d="M31.9823 58.7827L5.69823 32.4986C3.60164 30.402 2.20391 27.9645 1.50505 25.1861C0.823232 22.4077 0.831755 19.6463 1.53062 16.902C2.22948 14.1406 3.61869 11.7372 5.69823 9.69176C7.82891 7.59517 10.2579 6.20596 12.9852 5.52415C15.7295 4.82528 18.4653 4.82528 21.1926 5.52415C23.9369 6.22301 26.3744 7.61222 28.5051 9.69176L31.9823 13.0668L35.4596 9.69176C37.6073 7.61222 40.0448 6.22301 42.7721 5.52415C45.4994 4.82528 48.2266 4.82528 50.9539 5.52415C53.6982 6.20596 56.1357 7.59517 58.2664 9.69176C60.346 11.7372 61.7352 14.1406 62.434 16.902C63.1329 19.6463 63.1329 22.4077 62.434 25.1861C61.7522 27.9645 60.363 30.402 58.2664 32.4986L31.9823 58.7827Z" />
                    </svg>
                    <span className="favorite-count">{favoriteCount}</span>
                  </button>
                  <VoteButton post={post} />
                  {onCommentClick ? (
                    <a
                      href={`/post/${post.id}#comments`}
                      className="comments-button"
                      aria-label="Comments"
                      onClick={(e) => {
                        e.preventDefault();
                        onCommentClick(post);
                      }}
                    >
                      <svg
                        className="comment-icon"
                        width="64"
                        height="64"
                        viewBox="0 0 64 64"
                        fill="currentColor"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M53 10C57.9706 10 62 14.0294 62 19V39.8232C61.9999 44.7937 57.9773 48.8232 53.0068 48.8232C43.7145 48.8232 30.2547 48.8232 28 48.8232C24.5 48.8232 9.00001 61.764 12 56.9111C15 52.0583 13.5 48.8232 11 48.8232C6.02952 48.8232 2.00013 44.7937 2 39.8232V19C2 14.0294 6.02944 10 11 10H53ZM17 25C14.2386 25 12 27.2386 12 30C12 32.7614 14.2386 35 17 35C19.7614 35 22 32.7614 22 30C22 27.2386 19.7614 25 17 25ZM32 25C29.2386 25 27 27.2386 27 30C27 32.7614 29.2386 35 32 35C34.7614 35 37 32.7614 37 30C37 27.2386 34.7614 25 32 25ZM47 25C44.2386 25 42 27.2386 42 30C42 32.7614 44.2386 35 47 35C49.7614 35 52 32.7614 52 30C52 27.2386 49.7614 25 47 25Z"
                        />
                      </svg>
                      <span className="comments-count">{commentsCount}</span>
                    </a>
                  ) : (
                    <Link
                      href={`/post/${post.id}#comments`}
                      className="comments-button"
                      aria-label="Comments"
                    >
                      <svg
                        className="comment-icon"
                        width="64"
                        height="64"
                        viewBox="0 0 64 64"
                        fill="currentColor"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M53 10C57.9706 10 62 14.0294 62 19V39.8232C61.9999 44.7937 57.9773 48.8232 53.0068 48.8232C43.7145 48.8232 30.2547 48.8232 28 48.8232C24.5 48.8232 9.00001 61.764 12 56.9111C15 52.0583 13.5 48.8232 11 48.8232C6.02952 48.8232 2.00013 44.7937 2 39.8232V19C2 14.0294 6.02944 10 11 10H53ZM17 25C14.2386 25 12 27.2386 12 30C12 32.7614 14.2386 35 17 35C19.7614 35 22 32.7614 22 30C22 27.2386 19.7614 25 17 25ZM32 25C29.2386 25 27 27.2386 27 30C27 32.7614 29.2386 35 32 35C34.7614 35 37 32.7614 37 30C37 27.2386 34.7614 25 32 25ZM47 25C44.2386 25 42 27.2386 42 30C42 32.7614 44.2386 35 47 35C49.7614 35 52 32.7614 52 30C52 27.2386 49.7614 25 47 25Z"
                        />
                      </svg>
                      <span className="comments-count">{commentsCount}</span>
                    </Link>
                  )}
                  {canEdit ? (
                    <div className="edit-link ml-auto">
                      <Link href={`/fork/${post.id}`}>Fork</Link>
                      <Link href={`/edit/${post.id}`} className="ml-10">
                        Edit
                      </Link>
                    </div>
                  ) : post.license === 'all-rights-reserved' ? (
                    <span
                      className="edit-link disabled ml-auto"
                      title="This post is all rights reserved"
                    >
                      Fork
                    </span>
                  ) : (
                    <Link href={`/fork/${post.id}`} className="edit-link ml-auto">
                      Fork
                    </Link>
                  )}
                </div>
              </li>
            </Fragment>
          );
        })}
      </ul>
      {portalTarget ? createPortal(backToTopButton, portalTarget) : backToTopButton}
      {favoritesTooltip &&
        portalTarget &&
        (() => {
          const tooltipWidth = 300;
          const tooltipHeight = 32;
          const padding = 8;
          const showBelow = favoritesTooltip.y < tooltipHeight + padding * 2;
          const centeredLeft = favoritesTooltip.x - tooltipWidth / 2;
          const wouldOverflowLeft = centeredLeft < padding;
          const wouldOverflowRight = centeredLeft + tooltipWidth > window.innerWidth - padding;
          const needsClamp = wouldOverflowLeft || wouldOverflowRight;
          const left = needsClamp
            ? Math.max(padding, Math.min(centeredLeft, window.innerWidth - tooltipWidth - padding))
            : favoritesTooltip.x;
          const top = showBelow ? favoritesTooltip.y + 32 + padding : favoritesTooltip.y - padding;
          const transformX = needsClamp ? 'none' : 'translateX(-50%)';
          const transformY = showBelow ? 'none' : 'translateY(-100%)';
          const transform =
            `${transformX === 'none' ? '' : transformX} ${transformY === 'none' ? '' : transformY}`.trim() ||
            'none';

          return createPortal(
            <div
              className="favorites-tooltip"
              style={{
                position: 'fixed',
                left,
                top,
                transform,
                maxWidth: tooltipWidth,
              }}
            >
              {favoritesTooltip.usernames.length > 0
                ? favoritesTooltip.usernames.length > 5
                  ? `${favoritesTooltip.usernames.slice(0, 5).join(', ')} and ${favoritesTooltip.usernames.length - 5} others`
                  : favoritesTooltip.usernames.join(', ')
                : 'Loading...'}
            </div>,
            portalTarget,
          );
        })()}
    </>
  );
}

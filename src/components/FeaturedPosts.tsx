import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';
import { usePlayerStore } from '../hooks/usePlayerStore';
import { minimizeExpression } from '../utils/minimize-expression';
import { formatAuthorUsername, formatPostTitle } from '../utils/post-format';
import type { PostRow } from './PostList';

interface FeaturedPostsProps {
  playlistId: string;
  /** Null while they load */
  posts: PostRow[] | null;
  currentUserId?: string;
}

function PlayIcon({ isActive }: Readonly<{ isActive: boolean }>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d={isActive ? 'M3 3h10v10H3z' : 'M4 2l10 6-10 6z'} />
    </svg>
  );
}

function pluralize(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Posts of a playlist: the last one played is shown large with its code, above the whole list. */
export function FeaturedPosts({ playlistId, posts, currentUserId }: Readonly<FeaturedPostsProps>) {
  const { toggle, stop, isPlaying } = useBytebeatPlayer();
  const {
    currentPost,
    setPlaylist,
    setCurrentPostById,
    setAutoSkip,
    setCurrentUserId,
    startPlayTracking,
    stopPlayTracking,
  } = usePlayerStore();

  useEffect(() => {
    setCurrentUserId(currentUserId ?? null);
    // setCurrentUserId is a new function on each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Also follows the player bar. The selection stays when playback stops.
  const playedId = posts?.find((post) => post.id === currentPost?.id)?.id;
  if (playedId && playedId !== selectedId) setSelectedId(playedId);

  const isActive = (post: PostRow) => isPlaying && currentPost?.id === post.id;

  const handlePlay = async (post: PostRow) => {
    if (!posts) return;
    const wasActive = isActive(post);

    stopPlayTracking();
    await stop();
    if (wasActive) {
      setCurrentPostById(null);
      return;
    }

    const started = await toggle(post.expression, post.mode, post.sample_rate);
    setPlaylist(posts, post.id);
    if (started) startPlayTracking(post.id);
  };

  const handlePlayAll = () => {
    if (!posts) return;
    // Without it, the first post would play forever
    setAutoSkip(true);
    void handlePlay(posts[0]);
  };

  const selected = posts?.find((post) => post.id === selectedId) ?? posts?.[0];
  const activePost = posts?.find(isActive);

  const playLabel = (post: PostRow) =>
    `${isActive(post) ? 'Stop' : 'Play'} ${formatPostTitle(post.title)}`;

  return (
    <section className="featured-posts" aria-labelledby="featured-title">
      <div className="featured-header">
        <h3 id="featured-title">Featured</h3>
        {posts && (
          <button
            type="button"
            className="button primary"
            onClick={() => (activePost ? void handlePlay(activePost) : handlePlayAll())}
          >
            {activePost ? 'Stop' : 'Play all'}
          </button>
        )}
      </div>
      {!posts && <p className="text-centered">Loading featured posts…</p>}
      {posts && selected && (
        <>
          <article className={`featured-selected${isActive(selected) ? ' playing' : ''}`}>
            <pre className="featured-code">{minimizeExpression(selected.expression)}</pre>
            <div className="featured-info">
              <button
                type="button"
                className="featured-play-button"
                aria-label={playLabel(selected)}
                onClick={() => void handlePlay(selected)}
              >
                <PlayIcon isActive={isActive(selected)} />
              </button>
              <div className="featured-names">
                <strong className="featured-title">{formatPostTitle(selected.title)}</strong>
                <span className="secondary-text smaller">
                  {selected.author_username ? (
                    <Link href={`/u/${selected.author_username}`}>
                      @{formatAuthorUsername(selected.author_username)}
                    </Link>
                  ) : (
                    `@${formatAuthorUsername(selected.author_username)}`
                  )}{' '}
                  · {pluralize(selected.expression.length, 'character')}
                </span>
              </div>
              <div className="featured-links chips smaller">
                <span className="chip">♥ {selected.favorites_count ?? 0}</span>
                <span className="chip">{pluralize(selected.comments_count ?? 0, 'comment')}</span>
                <Link href={`/post/${selected.id}`}>Open</Link>
                {selected.license !== 'all-rights-reserved' && (
                  <Link href={`/fork/${selected.id}`}>Fork</Link>
                )}
              </div>
            </div>
          </article>
          <ol className="featured-list">
            {posts.map((post) => (
              <li key={post.id} className={isActive(post) ? 'playing' : undefined}>
                <button
                  type="button"
                  aria-label={playLabel(post)}
                  onClick={() => void handlePlay(post)}
                >
                  <PlayIcon isActive={isActive(post)} />
                  <strong className="featured-title">{formatPostTitle(post.title)}</strong>
                  <span className="featured-author secondary-text smaller">
                    @{formatAuthorUsername(post.author_username)}
                  </span>
                  <span className="featured-length secondary-text smaller">
                    {pluralize(post.expression.length, 'character')}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p>
            <Link href={`/playlists/${playlistId}`}>See the whole selection →</Link>
          </p>
        </>
      )}
    </section>
  );
}

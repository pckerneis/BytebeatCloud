import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';
import { usePlayerStore } from '../hooks/usePlayerStore';
import { getLatestPlaylistPosts } from '../services/playlistsClient';
import { formatAuthorUsername, formatPostTitle } from '../utils/post-format';
import { PostExpressionPlayer } from './PostExpressionPlayer';
import type { PostRow } from './PostList';

const FEATURED_COUNT = 6;

interface PlayButtonProps {
  post: PostRow;
  isActive: boolean;
  onClick: () => void;
}

function PlayButton({ post, isActive, onClick }: Readonly<PlayButtonProps>) {
  return (
    <button
      type="button"
      className="featured-play-button"
      aria-label={`${isActive ? 'Stop' : 'Play'} ${formatPostTitle(post.title)}`}
      onClick={onClick}
    >
      <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d={isActive ? 'M3 3h10v10H3z' : 'M4 2l10 6-10 6z'} />
      </svg>
    </button>
  );
}

function PostAuthor({ post }: Readonly<{ post: PostRow }>) {
  const username = formatAuthorUsername(post.author_username);
  return post.author_username ? (
    <Link href={`/u/${username}`}>@{username}</Link>
  ) : (
    <span>@{username}</span>
  );
}

function PostLength({ post }: Readonly<{ post: PostRow }>) {
  const length = post.expression.length;
  return (
    <>
      {length} character{length === 1 ? '' : 's'}
    </>
  );
}

/** The latest entries of a playlist: the last one shown large with its code, the others in a list. */
export function FeaturedPosts({ playlistId }: Readonly<{ playlistId: string }>) {
  const [posts, setPosts] = useState<PostRow[] | null>(null);
  const { toggle, stop, isPlaying } = useBytebeatPlayer();
  const {
    currentPost,
    setPlaylist,
    setCurrentPostById,
    setAutoSkip,
    startPlayTracking,
    stopPlayTracking,
  } = usePlayerStore();

  useEffect(() => {
    let cancelled = false;
    void getLatestPlaylistPosts(playlistId, FEATURED_COUNT).then((rows) => {
      if (!cancelled) setPosts(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [playlistId]);

  // Nothing to show, or the playlist could not be loaded
  if (posts?.length === 0) return null;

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

  const [lead, ...others] = posts ?? [];
  const isAnyActive = !!posts?.some(isActive);

  return (
    <section className="featured-posts" aria-labelledby="featured-title">
      <div className="featured-header">
        <h3 id="featured-title">Featured</h3>
        {posts && !isAnyActive && (
          <button type="button" className="button primary" onClick={handlePlayAll}>
            Play all
          </button>
        )}
      </div>
      {!lead && <p className="text-centered">Loading featured posts…</p>}
      {lead && (
        <>
          <article className={`featured-lead${isActive(lead) ? ' playing' : ''}`}>
            <PostExpressionPlayer
              expression={lead.expression}
              isActive={isActive(lead)}
              onTogglePlay={() => handlePlay(lead)}
              height={180}
              disableCopy={lead.license === 'all-rights-reserved'}
              hideOverlay
            />
            <div className="featured-lead-info">
              <PlayButton
                post={lead}
                isActive={isActive(lead)}
                onClick={() => void handlePlay(lead)}
              />
              <div className="featured-names">
                <Link href={`/post/${lead.id}`} className="featured-post-title">
                  {formatPostTitle(lead.title)}
                </Link>
                <span className="secondary-text smaller">
                  <PostAuthor post={lead} /> · <PostLength post={lead} />
                </span>
              </div>
            </div>
          </article>
          <ul className="featured-list">
            {others.map((post) => (
              <li key={post.id} className={isActive(post) ? 'playing' : undefined}>
                <PlayButton
                  post={post}
                  isActive={isActive(post)}
                  onClick={() => void handlePlay(post)}
                />
                <div className="featured-names">
                  <Link href={`/post/${post.id}`} className="featured-post-title">
                    {formatPostTitle(post.title)}
                  </Link>
                  <span className="smaller">
                    <PostAuthor post={post} />
                  </span>
                </div>
                <span className="featured-length secondary-text smaller">
                  <PostLength post={post} />
                </span>
              </li>
            ))}
          </ul>
          <p>
            <Link href={`/playlists/${playlistId}`}>See the whole selection →</Link>
          </p>
        </>
      )}
    </section>
  );
}

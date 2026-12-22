import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';
import { usePlayerStore } from '../hooks/usePlayerStore';
import { favoritePost, unfavoritePost } from '../services/favoritesClient';
import { minimizeExpression } from '../utils/minimize-expression';
import { formatAuthorUsername, formatPostTitle } from '../utils/post-format';
import { CroppedCode } from './CroppedCode';
import type { PostRow } from './PostList';
import { TextmodePlayer } from './TextmodePlayer';

/** Of the code or the visual, as in playlist-player.css */
const VIEW_HEIGHT = 170;

/** Shown for each post of the list */
const MAX_TAGS = 3;

interface PlaylistPlayerProps {
  /** At least one, with valid expressions */
  posts: PostRow[];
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

/** Player of a playlist: the last one played is shown large with its code or its textmode visual, above the whole list. */
export function PlaylistPlayer({
  posts: loadedPosts,
  currentUserId,
}: Readonly<PlaylistPlayerProps>) {
  const router = useRouter();
  const { toggle, stop, isPlaying } = useBytebeatPlayer();
  const {
    currentPost,
    setPlaylist,
    setCurrentPostById,
    setCurrentUserId,
    startPlayTracking,
    stopPlayTracking,
    updateFavoriteStateForPost,
  } = usePlayerStore();

  useEffect(() => {
    setCurrentUserId(currentUserId ?? null);
    // setCurrentUserId is a new function on each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  // Favorites changed since the posts were loaded
  const [favorites, setFavorites] = useState<
    Record<string, Pick<PostRow, 'favorites_count' | 'favorited_by_current_user'>>
  >({});
  const [favoritePending, setFavoritePending] = useState(false);
  const posts = loadedPosts.map((post) => ({ ...post, ...favorites[post.id] }));

  // The player bar can change them too
  useEffect(() => {
    if (!currentPost) return;
    const { id, favorites_count, favorited_by_current_user } = currentPost;
    setFavorites((prev) => ({ ...prev, [id]: { favorites_count, favorited_by_current_user } }));
  }, [currentPost]);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Also follows the player bar. The selection stays when playback stops.
  const playedId = posts.find((post) => post.id === currentPost?.id)?.id;
  if (playedId && playedId !== selectedId) setSelectedId(playedId);

  const isActive = (post: PostRow) => isPlaying && currentPost?.id === post.id;

  const handlePlay = async (post: PostRow) => {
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

  const handleFavorite = async (post: PostRow) => {
    if (!currentUserId) {
      await router.push('/login');
      return;
    }

    const favorited = !post.favorited_by_current_user;
    const count = Math.max(0, (post.favorites_count ?? 0) + (favorited ? 1 : -1));

    setFavoritePending(true);
    const { error } = await (favorited ? favoritePost : unfavoritePost)(currentUserId, post.id);
    setFavoritePending(false);
    if (error) {
      console.warn('Error updating favorite', error.message);
      return;
    }

    setFavorites((prev) => ({
      ...prev,
      [post.id]: { favorites_count: count, favorited_by_current_user: favorited },
    }));
    updateFavoriteStateForPost(post.id, favorited, count);
  };

  const selected = posts.find((post) => post.id === selectedId) ?? posts[0];

  const playLabel = (post: PostRow) =>
    `${isActive(post) ? 'Stop' : 'Play'} ${formatPostTitle(post.title)}`;

  return (
    <>
      <article className={`playlist-player-selected${isActive(selected) ? ' playing' : ''}`}>
        {selected.textmode_program ? (
          <div className="playlist-player-visual">
            <TextmodePlayer
              // Another post needs a new sandbox
              key={selected.id}
              program={selected.textmode_program}
              isActive={isActive(selected)}
              onTogglePlay={() => handlePlay(selected)}
              height={VIEW_HEIGHT}
              hideOverlay
            />
          </div>
        ) : (
          <CroppedCode
            className="playlist-player-code"
            // The block shows a few lines only
            code={minimizeExpression(selected.expression).slice(0, 1000)}
          />
        )}
        <div className="playlist-player-info">
          <button
            type="button"
            className="playlist-player-play-button"
            aria-label={playLabel(selected)}
            onClick={() => void handlePlay(selected)}
          >
            <PlayIcon isActive={isActive(selected)} />
          </button>
          <div className="playlist-player-names">
            <strong className="playlist-player-title">{formatPostTitle(selected.title)}</strong>
            <span className="secondary-text smaller">
              {selected.author_username ? (
                <Link href={`/u/${selected.author_username}`}>
                  @{formatAuthorUsername(selected.author_username)}
                </Link>
              ) : (
                `@${formatAuthorUsername(selected.author_username)}`
              )}{' '}
              · {pluralize(new TextEncoder().encode(selected.expression).length, 'byte')}
            </span>
          </div>
          <div className="playlist-player-links smaller">
            <button
              type="button"
              className={`favorite-button${
                selected.favorited_by_current_user ? ' favorited' : ''
              }${favoritePending ? ' pending' : ''}`}
              aria-label="Favorite"
              aria-pressed={!!selected.favorited_by_current_user}
              disabled={favoritePending}
              onClick={() => void handleFavorite(selected)}
            >
              ♥ <span className="favorite-count">{selected.favorites_count ?? 0}</span>
            </button>
            <Link href={`/post/${selected.id}#comments`} className="comments-button">
              {pluralize(selected.comments_count ?? 0, 'comment')}
            </Link>
            <Link href={`/post/${selected.id}`}>Open</Link>
            {selected.license !== 'all-rights-reserved' && (
              <Link href={`/fork/${selected.id}`}>Fork</Link>
            )}
          </div>
        </div>
      </article>
      <ol className="playlist-player-list">
        {posts.map((post) => (
          <li key={post.id} className={isActive(post) ? 'playing' : undefined}>
            <button
              type="button"
              aria-label={playLabel(post)}
              onClick={() => void handlePlay(post)}
            >
              <PlayIcon isActive={isActive(post)} />
              <strong className="playlist-player-title">{formatPostTitle(post.title)}</strong>
              {post.is_draft && (
                <span className="chips">
                  <span className="chip draft-badge">Draft</span>
                </span>
              )}
              <span className="playlist-player-author secondary-text">
                @{formatAuthorUsername(post.author_username)}
              </span>
            </button>
            {!!post.tags?.length && (
              <div className="playlist-player-tags">
                {[...post.tags]
                  .sort((a, b) => a.localeCompare(b))
                  .slice(0, MAX_TAGS)
                  .map((tag) => (
                    <Link key={tag} href={`/tags/${tag}`} className="secondary-text">
                      #{tag}
                    </Link>
                  ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

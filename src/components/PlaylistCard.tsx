import Link from 'next/link';
import { useState } from 'react';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';
import { usePlayerStore } from '../hooks/usePlayerStore';
import { getPlaylistPosts, type PlaylistSummary } from '../services/playlistsClient';
import { highlightTerms } from '../utils/highlight';
import { pluralize } from '../utils/pluralize';
import { formatAuthorUsername, formatPostTitle } from '../utils/post-format';
import { formatRelativeTime } from '../utils/time';
import { HighlightedText } from './HighlightedText';
import { PlayIcon } from './PlayIcon';

interface PlaylistCardProps {
  playlist: PlaylistSummary;
  showAuthor?: boolean;
  /** Marked in the title and the description */
  searchTerms?: string[];
}

// Last playlist played from a card. Kept when leaving the page.
let playedPlaylist: { id: string; postIds: Set<string> } | null = null;

export function PlaylistCard({
  playlist: { id, title, description, updated_at, owner_username, postsCount, firstPostTitles },
  showAuthor = true,
  searchTerms = [],
}: Readonly<PlaylistCardProps>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const {
    playlist: queue,
    currentPost,
    setPlaylist,
    setCurrentPostById,
    startPlayTracking,
    stopPlayTracking,
  } = usePlayerStore();
  const { toggle, isPlaying, stop } = useBytebeatPlayer();

  // Something else may have been played since
  const isActive =
    isPlaying &&
    !!currentPost &&
    playedPlaylist?.id === id &&
    queue.every((post) => playedPlaylist?.postIds.has(post.id));

  const handlePlay = async () => {
    if (loading) return;

    setLoading(true);
    setError('');
    try {
      stopPlayTracking();
      await stop();
      if (isActive) {
        setCurrentPostById(null);
        return;
      }

      const posts = (await getPlaylistPosts(id))?.filter((post) => !post.is_draft);
      if (!posts?.length) {
        setError('Unable to play this playlist.');
        return;
      }

      const [first] = posts;
      const started = await toggle(first.expression, first.mode, first.sample_rate);
      playedPlaylist = { id, postIds: new Set(posts.map((post) => post.id)) };
      setPlaylist(posts, first.id);
      if (started) startPlayTracking(first.id);
    } finally {
      setLoading(false);
    }
  };

  const othersCount = postsCount - firstPostTitles.length;

  return (
    <li className={`playlist-card${isActive ? ' playing' : ''}`}>
      <button
        type="button"
        className="playlist-player-play-button"
        aria-label={`${isActive ? 'Stop' : 'Play'} ${title}`}
        aria-busy={loading}
        disabled={loading || postsCount === 0}
        onClick={() => void handlePlay()}
      >
        <PlayIcon isActive={isActive} />
      </button>
      <div className="playlist-card-text">
        <div className="playlist-card-heading">
          <Link href={`/playlists/${id}`} className="playlist-card-title">
            <HighlightedText text={highlightTerms(title, searchTerms)} />
          </Link>
          <span className="secondary-text smaller">{pluralize(postsCount, 'post')}</span>
        </div>
        <div className="secondary-text smaller">
          {showAuthor && owner_username && (
            <>
              by <Link href={`/u/${owner_username}`}>@{formatAuthorUsername(owner_username)}</Link>{' '}
              ·{' '}
            </>
          )}
          {formatRelativeTime(updated_at)}
        </div>
        {description && (
          <p className="playlist-card-description">
            <HighlightedText text={highlightTerms(description, searchTerms)} />
          </p>
        )}
        {firstPostTitles.length > 0 && (
          <div className="playlist-card-posts secondary-text smaller">
            <span className="playlist-card-post-titles">
              ♪ {firstPostTitles.map(formatPostTitle).join(', ')}
            </span>
            {othersCount > 0 && <span>+{othersCount}</span>}
          </div>
        )}
        {error && <p className="error-message smaller">{error}</p>}
      </div>
    </li>
  );
}

import { useRouter } from 'next/router';
import { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { PlaylistPlayer } from '../../components/PlaylistPlayer';
import type { PostRow } from '../../components/PostList';
import { ShareButton } from '../../components/ShareButton';
import Head from 'next/head';
import Link from 'next/link';
import { BackButton } from '../../components/BackButton';
import { useSupabaseAuth } from '../../hooks/useSupabaseAuth';
import { getPlaylistPosts } from '../../services/playlistsClient';
import { formatAuthorUsername } from '../../utils/post-format';

interface PlaylistRow {
  id: string;
  title: string;
  description: string | null;
  visibility: 'public' | 'unlisted' | 'private';
  owner_id: string;
  owner_username: string;
  created_at: string;
  updated_at: string;
}

export default function PlaylistDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const playlistId = typeof id === 'string' ? id : null;

  const { user } = useSupabaseAuth();
  const currentUserId = useMemo(() => (user ? (user as any).id : null), [user]);

  const [playlist, setPlaylist] = useState<PlaylistRow | null>(null);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!playlistId) return;

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError('');
      setPlaylist(null);
      setPosts([]);

      // Load playlist metadata
      const { data: pl, error: plErr } = await supabase
        .rpc('get_playlist', { p_playlist_id: playlistId })
        .select(
          'id, title, description, visibility, owner_id, created_at, updated_at, owner:profiles!playlists_owner_id_fkey(username)',
        )
        .maybeSingle();

      if (cancelled) return;

      if (plErr || !pl) {
        setError('Playlist not found or not accessible.');
        setLoading(false);
        return;
      }

      const ownerField: any = (pl as any).owner;
      const ownerUsername: string = Array.isArray(ownerField)
        ? (ownerField[0]?.username as string) ?? ''
        : (ownerField?.username as string) ?? '';

      const playlistRow: PlaylistRow = {
        id: pl.id,
        title: pl.title,
        description: pl.description ?? null,
        visibility: pl.visibility,
        owner_id: pl.owner_id,
        owner_username: ownerUsername,
        created_at: pl.created_at,
        updated_at: pl.updated_at,
      };
      setPlaylist(playlistRow);

      const playlistPosts = await getPlaylistPosts(playlistId);

      if (cancelled) return;

      if (!playlistPosts) {
        setError('Failed to load posts for this playlist.');
        setLoading(false);
        return;
      }

      setPosts(playlistPosts);
      setLoading(false);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [playlistId]);

  const pageTitle = playlist
    ? `${playlist.title} - Playlist - BytebeatCloud`
    : 'Playlist - BytebeatCloud';

  return (
    <>
      <Head>
        <title>{pageTitle}</title>
      </Head>
      <section className="playlist-page">
        <BackButton />
        <div className="profile-title-row">
          <h2>{playlist?.title ?? 'Playlist'}</h2>
          {!loading &&
            !error &&
            playlist &&
            currentUserId &&
            playlist.owner_id === currentUserId && (
              <div className="profile-title-actions">
                <Link href={`/playlists/${playlistId}/edit`} className="button secondary">
                  Edit
                </Link>
              </div>
            )}
        </div>
        {loading && <p>Loading…</p>}
        {!loading && error && <p className="error-message">{error}</p>}
        {!loading && !error && playlist && (
          <>
            <div className="playlist-header">
              <div className="playlist-byline secondary-text">
                <span>
                  A playlist by{' '}
                  <Link href={`/u/${playlist.owner_username}`}>
                    @{formatAuthorUsername(playlist.owner_username)}
                  </Link>{' '}
                  · {posts.length} {posts.length === 1 ? 'post' : 'posts'}
                </span>
                <div className="chips">
                  <span className="chip">{playlist.visibility}</span>
                </div>
              </div>
              {playlist.description && (
                <p className="white-space-pre-wrap">{playlist.description}</p>
              )}
            </div>
            <div className="playlist-actions">
              {/* Nobody else could open the link of a private playlist */}
              {playlist.visibility !== 'private' && <ShareButton title={playlist.title} />}
            </div>
            {posts.length === 0 ? (
              <p className="secondary-text">No entries yet.</p>
            ) : (
              <PlaylistPlayer
                key={playlist.id}
                posts={posts}
                currentUserId={currentUserId ?? undefined}
              />
            )}
          </>
        )}
      </section>
    </>
  );
}

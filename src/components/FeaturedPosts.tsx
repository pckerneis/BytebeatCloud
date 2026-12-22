import Link from 'next/link';
import { PlaylistPlayer } from './PlaylistPlayer';
import type { PostRow } from './PostList';

interface FeaturedPostsProps {
  playlistId: string;
  /** Null while they load */
  posts: PostRow[] | null;
  currentUserId?: string;
}

export function FeaturedPosts({ playlistId, posts, currentUserId }: Readonly<FeaturedPostsProps>) {
  return (
    <fieldset className="featured-posts">
      <legend>Featured</legend>
      {posts ? (
        <>
          <PlaylistPlayer posts={posts} currentUserId={currentUserId} />
          <p className="featured-more">
            <Link href={`/playlists/${playlistId}`}>See the whole selection →</Link>
          </p>
        </>
      ) : (
        <p className="text-centered">Loading featured posts…</p>
      )}
    </fieldset>
  );
}

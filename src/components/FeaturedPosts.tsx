import { PlaylistPlayer } from './PlaylistPlayer';
import type { PostRow } from './PostList';

interface FeaturedPostsProps {
  /** Null while they load */
  posts: PostRow[] | null;
  currentUserId?: string;
}

export function FeaturedPosts({ posts, currentUserId }: Readonly<FeaturedPostsProps>) {
  return (
    <fieldset className="featured-posts">
      <legend>Featured</legend>
      {posts ? (
        <PlaylistPlayer posts={posts} currentUserId={currentUserId} />
      ) : (
        <p className="text-centered">Loading featured posts…</p>
      )}
    </fieldset>
  );
}

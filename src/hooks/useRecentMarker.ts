import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import type { PostListMarker, PostRow } from '../components/PostList';
import {
  firstSeenIndex,
  loadRecentVisit,
  openRecentList,
  saveRecentVisit,
  seenUntilAt,
} from '../model/recentVisit';

function loadSeenUntil(): number | null {
  return seenUntilAt(loadRecentVisit(), Date.now());
}

function continueVisit() {
  const visit = loadRecentVisit();
  if (visit) saveRecentVisit({ ...visit, activeAt: Date.now() });
}

/**
 * Marks where the posts of the last visit start in the Recent tab. The marker stays in place while
 * the list is open, and when it is opened again shortly after.
 *
 * @param posts The posts on screen, or null when the Recent list is not shown
 * @param isFiltered A filtered list shows the marker, but does not count as a visit: it leaves
 * out new posts
 */
export function useRecentMarker(
  posts: PostRow[] | null,
  isFiltered: boolean,
): PostListMarker | undefined {
  const router = useRouter();
  const firstPost = posts?.[0];
  const postCount = posts?.length ?? 0;
  const countsAsVisit = !!firstPost && !isFiltered;

  // Loading the list again gives other objects, loading more posts keeps the first one
  const [openedPost, setOpenedPost] = useState<PostRow | undefined>();
  const [seenUntil, setSeenUntil] = useState<number | null>(null);
  if (firstPost && firstPost !== openedPost) {
    setOpenedPost(firstPost);
    setSeenUntil(loadSeenUntil());
  }

  // Runs again when more posts are loaded: the visitor is still reading the list
  const savedPostRef = useRef<PostRow | undefined>(undefined);
  useEffect(() => {
    if (!firstPost?.published_at || isFiltered) return;
    if (savedPostRef.current === firstPost) {
      continueVisit();
    } else {
      savedPostRef.current = firstPost;
      const newestPost = Date.parse(firstPost.published_at);
      saveRecentVisit(openRecentList(loadRecentVisit(), newestPost, Date.now()));
    }
  }, [firstPost, postCount, isFiltered]);

  // Opening a post or leaving the page
  useEffect(() => {
    if (!countsAsVisit) return;
    router.events.on('routeChangeStart', continueVisit);
    return () => router.events.off('routeChangeStart', continueVisit);
  }, [countsAsVisit, router.events]);

  const index = posts ? firstSeenIndex(posts, seenUntil) : -1;
  if (index < 0) return undefined;
  return {
    index,
    text: index === 0 ? 'No new posts since your last visit' : '↑ New since your last visit',
  };
}

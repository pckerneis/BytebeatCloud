/**
 * What this browser showed in the Recent tab of Explore, to tell new posts from those that were
 * already there on the last visit. Times are in milliseconds.
 */
export interface RecentVisit {
  /** Publication date of the newest post listed before the current visit, null on the first one */
  seenUntil: number | null;
  /** Publication date of the newest post listed so far */
  newest: number;
  /** When the list was last used */
  activeAt: number;
}

/** Without using the list for this long, the next time counts as a new visit */
export const VISIT_GAP_MS = 30 * 60 * 1000;

const STORAGE_KEY = 'recent-visit';

/** The limit between new posts and older ones, for a list opened now */
export function seenUntilAt(visit: RecentVisit | null, now: number): number | null {
  if (!visit) return null;
  const elapsed = now - visit.activeAt;
  // Negative when the clock of the device was set back
  const isSameVisit = elapsed >= 0 && elapsed < VISIT_GAP_MS;
  return isSameVisit ? visit.seenUntil : visit.newest;
}

export function openRecentList(
  visit: RecentVisit | null,
  newestPost: number,
  now: number,
): RecentVisit {
  return {
    seenUntil: seenUntilAt(visit, now),
    newest: Math.max(visit?.newest ?? newestPost, newestPost),
    activeAt: now,
  };
}

/** Index of the first post that was already there, or -1 when it is not loaded or unknown */
export function firstSeenIndex(
  posts: { published_at?: string | null }[],
  seenUntil: number | null,
): number {
  if (seenUntil === null) return -1;
  return posts.findIndex(
    (post) => !!post.published_at && Date.parse(post.published_at) <= seenUntil,
  );
}

export function parseRecentVisit(stored: string | null): RecentVisit | null {
  try {
    const visit = JSON.parse(stored ?? 'null');
    const isValid =
      Number.isFinite(visit?.newest) &&
      Number.isFinite(visit.activeAt) &&
      (visit.seenUntil === null || Number.isFinite(visit.seenUntil));
    return isValid ? visit : null;
  } catch {
    return null;
  }
}

export function loadRecentVisit(): RecentVisit | null {
  try {
    return parseRecentVisit(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveRecentVisit(visit: RecentVisit) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(visit));
  } catch {
    // Without storage, there is no marker
  }
}

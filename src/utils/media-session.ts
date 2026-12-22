import { formatAuthorUsername, formatPostTitle } from './post-format';

interface PlayedPost {
  title: string;
  author_username?: string | null;
}

let lastKey: string | null = null;

/**
 * Tell the system what is playing, for the lock screen and Control Center on iOS.
 * Without a post (e.g. when playing from the editor), iOS shows the site's address.
 *
 * There are deliberately no 'play' and 'pause' action handlers: they would pause with
 * AudioContext.suspend(), after which iOS removes the controls from the lock screen. By default,
 * iOS pauses the context itself and can resume it; useBytebeatPlayer follows its state.
 */
export function updateMediaMetadata(post: PlayedPost | null) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

  const title = post ? formatPostTitle(post.title) : '';
  const artist = post ? `@${formatAuthorUsername(post.author_username)}` : '';
  const key = post ? JSON.stringify([title, artist]) : null;
  if (key === lastKey) return;
  lastKey = key;

  navigator.mediaSession.metadata = post
    ? new MediaMetadata({
        title,
        artist,
        // iOS shows transparent areas in white, so this icon is opaque, unlike the app's
        artwork: [{ src: '/icons/media-artwork-512.png', sizes: '512x512', type: 'image/png' }],
      })
    : null;
}

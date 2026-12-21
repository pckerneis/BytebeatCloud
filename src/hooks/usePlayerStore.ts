import { useEffect, useState } from 'react';
import type { PostRow } from '../components/PostList';
import { recordPlayEvent } from '../services/playEventsClient';
import { updateMediaMetadata } from '../utils/media-session';

interface PlayerStoreState {
  playlist: PostRow[];
  currentIndex: number;
  autoSkipEnabled?: boolean;
}

interface PlayerStoreSnapshot extends PlayerStoreState {
  currentPost: PostRow | null;
}

// Simple module-level store shared across the app.
let playlist: PostRow[] = [];
let currentIndex = -1;
let autoSkipEnabled = false;

// Play tracking state
let currentPlayStartTime: number | null = null;
let currentPlayingPostId: string | null = null;
// Post whose tracking was stopped because the system paused it (e.g. from the lock screen)
let pausedPlayingPostId: string | null = null;
let currentUserId: string | null = null;

const listeners = new Set<(state: PlayerStoreSnapshot) => void>();

function getSnapshot(): PlayerStoreSnapshot {
  return {
    playlist,
    currentIndex,
    currentPost:
      currentIndex >= 0 && currentIndex < playlist.length ? playlist[currentIndex] : null,
    autoSkipEnabled,
  };
}

function emit() {
  const snapshot = getSnapshot();
  updateMediaMetadata(snapshot.currentPost);
  listeners.forEach((listener) => listener(snapshot));
}

function shuffleArray<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function setPlaylistInternal(newPlaylist: PostRow[], startPostId: string | null) {
  playlist = newPlaylist;
  if (!startPostId) {
    currentIndex = newPlaylist.length > 0 ? 0 : -1;
  } else {
    const idx = newPlaylist.findIndex((p) => p.id === startPostId);
    currentIndex = idx >= 0 ? idx : newPlaylist.length > 0 ? 0 : -1;
  }
  emit();
}

function setCurrentPostByIdInternal(postId: string | null) {
  if (!postId) {
    currentIndex = -1;
  } else {
    currentIndex = playlist.findIndex((p) => p.id === postId);
  }
  emit();
}

function stepInternal(direction: 1 | -1): PlayerStoreSnapshot {
  if (playlist.length === 0) {
    currentIndex = -1;
    emit();
    return getSnapshot();
  }

  if (currentIndex < 0 || currentIndex >= playlist.length) {
    currentIndex = 0;
  } else {
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= playlist.length) {
      if (autoSkipEnabled) {
        currentIndex = nextIndex < 0 ? playlist.length - 1 : 0;
      } else {
        // Clamp at ends; stay on current index.
        currentIndex = Math.max(0, Math.min(currentIndex, playlist.length - 1));
      }
    } else {
      currentIndex = nextIndex;
    }
  }

  emit();
  return getSnapshot();
}

function updateFavoriteStateInternal(postId: string, favorited: boolean, count: number) {
  playlist = playlist.map((p) =>
    p.id === postId
      ? {
          ...p,
          favorites_count: count,
          favorited_by_current_user: favorited,
        }
      : p,
  );
  emit();
}

function removeFromPlaylistInternal(postId: string) {
  const removedIndex = playlist.findIndex((p) => p.id === postId);
  if (removedIndex === -1) return;

  playlist = playlist.filter((p) => p.id !== postId);

  // Adjust currentIndex if needed
  if (currentIndex === removedIndex) {
    // If we're removing the current post, move to the next one (or previous if at end)
    if (playlist.length === 0) {
      currentIndex = -1;
    } else if (currentIndex >= playlist.length) {
      currentIndex = playlist.length - 1;
    }
    // else keep currentIndex the same (it now points to what was the next item)
  } else if (currentIndex > removedIndex) {
    // If we removed something before the current index, shift down
    currentIndex--;
  }

  emit();
}

function reorderPlaylistInternal(fromIndex: number, toIndex: number) {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= playlist.length ||
    toIndex >= playlist.length
  ) {
    return;
  }

  const newPlaylist = [...playlist];
  const [movedItem] = newPlaylist.splice(fromIndex, 1);
  newPlaylist.splice(toIndex, 0, movedItem);
  playlist = newPlaylist;

  // Update currentIndex to track the current post
  if (currentIndex === fromIndex) {
    currentIndex = toIndex;
  } else if (fromIndex < currentIndex && toIndex >= currentIndex) {
    currentIndex--;
  } else if (fromIndex > currentIndex && toIndex <= currentIndex) {
    currentIndex++;
  }

  emit();
}

function setCurrentUserIdInternal(userId: string | null) {
  currentUserId = userId;
}

function startPlayTrackingInternal(postId: string) {
  // If already tracking a different post, flush it first
  if (currentPlayingPostId && currentPlayingPostId !== postId) {
    stopPlayTrackingInternal();
  }
  pausedPlayingPostId = null;
  currentPlayingPostId = postId;
  currentPlayStartTime = Date.now();
}

function stopPlayTrackingInternal() {
  if (currentPlayingPostId && currentPlayStartTime) {
    const durationMs = Date.now() - currentPlayStartTime;
    const durationSeconds = Math.round(durationMs / 1000);

    if (durationSeconds > 0) {
      // Fire and forget - don't block on the API call
      void recordPlayEvent(currentPlayingPostId, durationSeconds, currentUserId ?? undefined);
    }
  }
  currentPlayingPostId = null;
  currentPlayStartTime = null;
  pausedPlayingPostId = null;
}

// Playback started from the app is tracked with start/stopPlayTracking. This handles what is left:
// pauses and resumes that come from the system, so that paused time is not counted as listening.
function syncPlayTrackingInternal(isPlaying: boolean) {
  if (!isPlaying && currentPlayingPostId) {
    const postId = currentPlayingPostId;
    stopPlayTrackingInternal();
    pausedPlayingPostId = postId;
  } else if (
    isPlaying &&
    pausedPlayingPostId &&
    pausedPlayingPostId === getSnapshot().currentPost?.id
  ) {
    startPlayTrackingInternal(pausedPlayingPostId);
  }
}

export function usePlayerStore() {
  const [state, setState] = useState<PlayerStoreSnapshot>(() => getSnapshot());

  useEffect(() => {
    const listener = (s: PlayerStoreSnapshot) => {
      setState(s);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  // Initialize from localStorage once on first hook usage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const autoSkipStr = window.localStorage.getItem('player-autoskip-enabled');

      if (autoSkipStr != null) {
        const v = autoSkipStr === 'true';
        if (autoSkipEnabled !== v) {
          autoSkipEnabled = v;
          emit();
        }
      }
    } catch {}
  }, []);

  return {
    playlist: state.playlist,
    currentIndex: state.currentIndex,
    currentPost: state.currentPost,
    setPlaylist: (posts: PostRow[], startPostId: string | null) =>
      setPlaylistInternal(posts, startPostId),
    setCurrentPostById: (postId: string | null) => setCurrentPostByIdInternal(postId),
    next: () => stepInternal(1).currentPost,
    prev: () => stepInternal(-1).currentPost,
    updateFavoriteStateForPost: (postId: string, favorited: boolean, count: number) =>
      updateFavoriteStateInternal(postId, favorited, count),
    removeFromPlaylist: (postId: string) => removeFromPlaylistInternal(postId),
    reorderPlaylist: (fromIndex: number, toIndex: number) =>
      reorderPlaylistInternal(fromIndex, toIndex),
    setCurrentUserId: (userId: string | null) => setCurrentUserIdInternal(userId),
    startPlayTracking: (postId: string) => startPlayTrackingInternal(postId),
    stopPlayTracking: () => stopPlayTrackingInternal(),
    syncPlayTracking: (isPlaying: boolean) => syncPlayTrackingInternal(isPlaying),
    // Auto-skip controls
    autoSkipEnabled: autoSkipEnabled,
    setAutoSkip: (enabled: boolean) => {
      autoSkipEnabled = enabled;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('player-autoskip-enabled', String(enabled));
        }
      } catch {}
      emit();
    },
    shufflePlaylist: () => {
      if (playlist.length > 1) {
        const current = state.currentPost;
        // Keep current post at the front, shuffle the rest
        if (current) {
          const rest = playlist.filter((p) => p.id !== current.id);
          playlist = [current, ...shuffleArray(rest)];
          currentIndex = 0;
        } else {
          playlist = shuffleArray(playlist);
        }
        emit();
      }
    },
  };
}

// Initialize persisted flags on first hook mount
// This effect must be outside the returned object but inside the module scope of the hook function.
// It runs when usePlayerStore is called and the component mounts.
export function __initPlayerStorePersistence() {}

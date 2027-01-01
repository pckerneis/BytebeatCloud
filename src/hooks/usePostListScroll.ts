import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { savePostListScroll } from '../services/postListCache';
import { isBackNavigation } from '../utils/back-navigation';

// The code editors of a list take a few frames to get their height
const MAX_ATTEMPTS = 60;

export function restorePostListScroll(scrollY: number) {
  if (scrollY > 0) requestAnimationFrame(() => scrollWhenTallEnough(scrollY));
}

function scrollWhenTallEnough(scrollY: number, attempt = 0) {
  const main = document.querySelector('main');
  if (!main) return;
  if (main.scrollHeight - main.clientHeight >= scrollY || attempt >= MAX_ATTEMPTS) {
    main.scrollTo(0, scrollY);
  } else {
    requestAnimationFrame(() => scrollWhenTallEnough(scrollY, attempt + 1));
  }
}

/**
 * Remembers the scroll position of a cached post list when leaving the page, to
 * restore it when coming back with the back button. A page opened from a link starts at the top.
 */
export function usePostListScroll(key: string | null, isListShown = true) {
  const router = useRouter();
  const canRestoreRef = useRef(isBackNavigation());

  useEffect(() => {
    if (!key || !isListShown) return;
    const save = () => savePostListScroll(key, document.querySelector('main')?.scrollTop ?? 0);
    router.events.on('routeChangeStart', save);
    return () => router.events.off('routeChangeStart', save);
  }, [key, isListShown, router.events]);

  /**
   * To call when the list loads for the first time. Whether the visitor came back to it, and
   * expects it as they left it. Later loads, e.g. of another tab, are not returns.
   */
  const takeBackNavigation = useCallback(() => {
    const isBack = canRestoreRef.current;
    canRestoreRef.current = false;
    return isBack;
  }, []);

  return takeBackNavigation;
}

import Router from 'next/router';

let isPopPending = false;
let isBack = false;

if (typeof window !== 'undefined') {
  // Captured, to run before the listener of Next.js, which starts the route change
  window.addEventListener('popstate', () => (isPopPending = true), true);
  Router.events.on('routeChangeStart', () => {
    isBack = isPopPending;
    isPopPending = false;
  });
}

/** Whether the current page was reached with the back or forward button, not with a link */
export function isBackNavigation(): boolean {
  return isBack;
}

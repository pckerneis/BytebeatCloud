import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False while React hydrates the static HTML, then true. For text that depends on the browser
 * (localStorage...): React keeps the text of the static HTML when the first render differs, so
 * that render has to match it.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

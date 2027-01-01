import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';

interface UseTabStateOptions<T> {
  /** Query parameter name (default: 'tab') */
  queryParam?: string;
  /** Callback when tab changes (useful for resetting pagination, etc.) */
  onTabChange?: (tab: T) => void;
}

/**
 * Hook to manage tab state synced with URL query parameter.
 * - Reads initial tab from URL on mount
 * - Updates URL (shallow) when tab changes
 * - Syncs state if URL changes externally
 * - Optionally calls onTabChange callback
 */
export function useTabState<T extends string>(
  tabs: readonly T[],
  defaultTab: T,
  options: UseTabStateOptions<T> = {},
) {
  const { queryParam = 'tab', onTabChange } = options;
  const router = useRouter();

  const param = router.query[queryParam] as string;
  const tabFromUrl = tabs.includes(param as T) ? (param as T) : defaultTab;
  const [activeTab, setActiveTabState] = useState<T>(tabFromUrl);

  // Follow the URL only when it changes. It is updated a bit after the state, so comparing the
  // two would go back to the previous tab for a moment, and load its content again.
  const [lastTabFromUrl, setLastTabFromUrl] = useState<T>(tabFromUrl);
  const [externalChanges, setExternalChanges] = useState(0);
  if (tabFromUrl !== lastTabFromUrl) {
    setLastTabFromUrl(tabFromUrl);
    if (tabFromUrl !== activeTab) {
      setActiveTabState(tabFromUrl);
      setExternalChanges((count) => count + 1);
    }
  }

  useEffect(() => {
    if (externalChanges > 0) onTabChange?.(activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalChanges]);

  const setActiveTab = (tab: T) => {
    if (tab === activeTab) return;

    // Update URL immediately (this is fast and non-blocking)
    void router.replace(
      { pathname: router.pathname, query: { ...router.query, [queryParam]: tab } },
      undefined,
      { shallow: true },
    );

    // Then update state (this may trigger expensive re-renders)
    setActiveTabState(tab);
    onTabChange?.(tab);
  };

  return [activeTab, setActiveTab] as const;
}

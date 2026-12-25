import { useSyncExternalStore } from 'react';
import {
  DEFAULT_AUTOCOMPLETE_MODE,
  parseAutocompleteMode,
  type AutocompleteMode,
} from '../model/autocompleteMode';

const STORAGE_KEY = 'editor-autocomplete';

let current: AutocompleteMode | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): AutocompleteMode {
  if (current === null) {
    try {
      current = parseAutocompleteMode(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      current = DEFAULT_AUTOCOMPLETE_MODE;
    }
  }
  return current;
}

function setAutocompleteMode(mode: AutocompleteMode) {
  current = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // The choice then lasts until the page is reloaded
  }
  listeners.forEach((listener) => listener());
}

/** How the code editor suggests names. Kept per device, since it depends on the keyboard. */
export function useAutocompleteMode() {
  const autocompleteMode = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => DEFAULT_AUTOCOMPLETE_MODE,
  );
  return { autocompleteMode, setAutocompleteMode };
}

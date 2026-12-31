import { useSyncExternalStore } from 'react';
import {
  colorNextLetter,
  INITIAL_NEW_YEAR_STATE,
  isNewYearPeriod,
  loadLetters,
  NewYearState,
  saveLetters,
} from '../model/newYear';

// Kept outside React: the layout is unmounted by pages that have their own, such as focus mode.
let state: NewYearState | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getState(): NewYearState {
  state ??= { letters: loadLetters(), running: false };
  return state;
}

function setState(next: NewYearState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function advance() {
  const next = colorNextLetter(getState());
  saveLetters(next.letters);
  setState(next);
}

function toggle() {
  const current = getState();
  setState({ ...current, running: !current.running });
}

export function useNewYear() {
  // Pages are prerendered, so the date is only read in the browser.
  const active = useSyncExternalStore(
    subscribe,
    () => isNewYearPeriod(new Date()),
    () => false,
  );
  const { letters, running } = useSyncExternalStore(
    subscribe,
    getState,
    () => INITIAL_NEW_YEAR_STATE,
  );
  return { active, letters, running, advance, toggle };
}

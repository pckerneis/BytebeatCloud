/** Title easter egg: each click colors one more letter, and the full title starts fireworks. */

export const APP_NAME = 'BytebeatCloud';
export const NEW_YEAR = 2027;

const STORAGE_KEY = `new-year-${NEW_YEAR}`;

/** From December 31 to January 4 included, in the visitor's own time zone. */
export function isNewYearPeriod(date: Date): boolean {
  return date >= new Date(NEW_YEAR - 1, 11, 31) && date < new Date(NEW_YEAR, 0, 5);
}

export interface NewYearState {
  /** Number of colored letters. The first one is colored from the start, as a hint. */
  letters: number;
  running: boolean;
}

export const INITIAL_NEW_YEAR_STATE: NewYearState = { letters: 1, running: false };

export function isUnlocked(state: NewYearState): boolean {
  return state.letters >= APP_NAME.length;
}

export function colorNextLetter(state: NewYearState): NewYearState {
  if (isUnlocked(state)) return state;
  const letters = state.letters + 1;
  return { letters, running: letters === APP_NAME.length };
}

/** Hue distance from the theme's accent color, never close to 0 so that letters stand out. */
export function letterHueShift(index: number): number {
  const shift = 180 + index * 20;
  return shift <= 300 ? shift : shift - 260;
}

export function loadLetters(): number {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(stored) && stored >= 1 && stored <= APP_NAME.length ? stored : 1;
  } catch {
    return 1;
  }
}

export function saveLetters(letters: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(letters));
  } catch {
    // Storage can be unavailable: progress then lasts until the page is reloaded.
  }
}

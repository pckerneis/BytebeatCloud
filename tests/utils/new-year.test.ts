import { describe, it, expect } from 'vitest';
import {
  APP_NAME,
  colorNextLetter,
  INITIAL_NEW_YEAR_STATE,
  isNewYearPeriod,
  isUnlocked,
  letterHueShift,
} from '../../src/model/newYear';

describe('isNewYearPeriod', () => {
  it('covers December 31 to January 4, in local time', () => {
    expect(isNewYearPeriod(new Date(2026, 11, 30, 23, 59))).toBe(false);
    expect(isNewYearPeriod(new Date(2026, 11, 31))).toBe(true);
    expect(isNewYearPeriod(new Date(2027, 0, 4, 23, 59))).toBe(true);
    expect(isNewYearPeriod(new Date(2027, 0, 5))).toBe(false);
  });
});

describe('colorNextLetter', () => {
  it('starts the show with the last letter, and only then', () => {
    let state = INITIAL_NEW_YEAR_STATE;
    for (let i = 1; i < APP_NAME.length; i++) {
      expect(state.running).toBe(false);
      state = colorNextLetter(state);
    }
    expect(state).toEqual({ letters: APP_NAME.length, running: true });
    expect(isUnlocked(state)).toBe(true);
  });

  it('does not restart a stopped show', () => {
    const stopped = { letters: APP_NAME.length, running: false };
    expect(colorNextLetter(stopped)).toBe(stopped);
  });
});

describe('letterHueShift', () => {
  it('gives each letter its own hue, away from the accent color', () => {
    const shifts = [...APP_NAME].map((_, i) => letterHueShift(i));
    expect(new Set(shifts).size).toBe(APP_NAME.length);
    shifts.forEach((shift) => {
      expect(shift).toBeGreaterThanOrEqual(60);
      expect(shift).toBeLessThanOrEqual(300);
    });
  });
});

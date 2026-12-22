import { describe, it, expect } from 'vitest';
import {
  parseCategories,
  toCategoryCondition,
  toggleCategory,
  toPostCategory,
} from '../../src/model/postCategory';

describe('parseCategories', () => {
  it('reads known categories, without duplicates', () => {
    expect(parseCategories('none,shitpost,track,nope,track')).toEqual([
      'track',
      'shitpost',
      'none',
    ]);
  });

  it('is empty when there is no usable value', () => {
    expect(parseCategories(undefined)).toEqual([]);
    expect(parseCategories('')).toEqual([]);
    expect(parseCategories(['track', 'cover'])).toEqual([]);
  });
});

describe('toggleCategory', () => {
  it('adds and removes a category', () => {
    expect(toggleCategory(['track'], 'cover')).toEqual(['track', 'cover']);
    expect(toggleCategory(['track', 'cover'], 'track')).toEqual(['cover']);
  });

  it('goes back to all posts when everything is picked', () => {
    expect(toggleCategory(['track', 'cover', 'experiment', 'shitpost'], 'none')).toEqual([]);
  });
});

describe('toPostCategory', () => {
  it('rejects unknown values', () => {
    expect(toPostCategory('cover')).toBe('cover');
    expect(toPostCategory('song')).toBeNull();
    expect(toPostCategory('none')).toBeNull();
    expect(toPostCategory(undefined)).toBeNull();
  });
});

describe('toCategoryCondition', () => {
  it('matches posts without a category only when asked to', () => {
    expect(toCategoryCondition(['track', 'cover'])).toBe('category.in.(track,cover)');
    expect(toCategoryCondition(['track', 'none'])).toBe('category.in.(track),category.is.null');
    expect(toCategoryCondition(['none'])).toBe('category.in.(),category.is.null');
  });
});

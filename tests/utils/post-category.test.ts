import { describe, it, expect } from 'vitest';
import { parseCategories, toggleCategory, toPostCategory } from '../../src/model/postCategory';

describe('parseCategories', () => {
  it('reads known categories, without duplicates', () => {
    expect(parseCategories('shitpost,track,nope,track')).toEqual(['track', 'shitpost']);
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

  it('goes back to all posts when every category is picked', () => {
    expect(toggleCategory(['track', 'cover', 'experiment'], 'shitpost')).toEqual([]);
  });
});

describe('toPostCategory', () => {
  it('rejects unknown values', () => {
    expect(toPostCategory('cover')).toBe('cover');
    expect(toPostCategory('song')).toBeNull();
    expect(toPostCategory(undefined)).toBeNull();
  });
});

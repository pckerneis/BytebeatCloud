import { describe, expect, it } from 'vitest';
import { toWordConditions } from '../../src/utils/like';

describe('toWordConditions', () => {
  it('returns one condition per word, over all columns', () => {
    expect(toWordConditions('  chill  beats ', ['title', 'description'])).toEqual([
      'title.ilike."%chill%",description.ilike."%chill%"',
      'title.ilike."%beats%",description.ilike."%beats%"',
    ]);
  });

  it('returns nothing for a blank text', () => {
    expect(toWordConditions('  ', ['title'])).toEqual([]);
  });

  it('keeps syntax and wildcards from being interpreted', () => {
    expect(toWordConditions('a,b)', ['title'])).toEqual(['title.ilike."%a,b)%"']);
    expect(toWordConditions('100%', ['title'])).toEqual(['title.ilike."%100\\\\%%"']);
    expect(toWordConditions('"\\', ['title'])).toEqual(['title.ilike."%\\"\\\\\\\\%"']);
    expect(toWordConditions('t*5', ['title'])).toEqual(['title.ilike."%t_5%"']);
  });
});

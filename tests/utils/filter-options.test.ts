import { describe, it, expect } from 'vitest';
import { toggleOption } from '../../src/model/filterOptions';

const OPTIONS = ['a', 'b', 'c'].map((value) => ({ value, label: value }));

describe('toggleOption', () => {
  it('adds and removes an option', () => {
    expect(toggleOption(OPTIONS, ['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleOption(OPTIONS, ['a', 'b'], 'a')).toEqual(['b']);
  });

  it('goes back to all posts when everything is picked', () => {
    expect(toggleOption(OPTIONS, ['a', 'b'], 'c')).toEqual([]);
  });
});

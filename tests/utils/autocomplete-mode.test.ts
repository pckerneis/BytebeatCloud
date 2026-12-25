import { describe, expect, it } from 'vitest';
import {
  autocompleteOptions,
  displayedAutocompleteMode,
  parseAutocompleteMode,
} from '../../src/model/autocompleteMode';

describe('autocomplete mode', () => {
  it('reads the stored choice', () => {
    expect(parseAutocompleteMode('typing')).toBe('typing');
    expect(parseAutocompleteMode('off')).toBe('off');
  });

  it('falls back to the shortcut for a missing or unknown choice', () => {
    expect(parseAutocompleteMode(null)).toBe('shortcut');
    expect(parseAutocompleteMode('always')).toBe('shortcut');
  });

  it('leaves the shortcut out on phones', () => {
    expect(autocompleteOptions(false).map((o) => o.value)).toEqual(['typing', 'shortcut', 'off']);
    expect(autocompleteOptions(true).map((o) => o.value)).toEqual(['typing', 'off']);
  });

  it('shows the shortcut as off on phones only', () => {
    expect(displayedAutocompleteMode('shortcut', true)).toBe('off');
    expect(displayedAutocompleteMode('typing', true)).toBe('typing');
    expect(displayedAutocompleteMode('shortcut', false)).toBe('shortcut');
  });
});

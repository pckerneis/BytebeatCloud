import { describe, expect, it } from 'vitest';
import { formatPostByAuthor, formatPostTitle, UNTITLED_POST } from '../../src/utils/post-format';

describe('formatPostTitle', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['an empty title', ''],
    ['a single space', ' '],
    ['tabs, line breaks and non-breaking spaces', '\t\n\u00a0'],
    ['zero-width characters', '\u200b\u200d\ufeff'],
    ['a Hangul filler', '\u3164'],
    ['a blank Braille pattern', '\u2800'],
  ])('falls back for %s', (_, title) => {
    expect(formatPostTitle(title)).toBe(UNTITLED_POST);
  });

  it.each(['moment', ' padded ', '.', '💀', '🚭️', '👩‍🚀', '█▄█', '한글'])('keeps %j', (title) => {
    expect(formatPostTitle(title)).toBe(title);
  });
});

describe('formatPostByAuthor', () => {
  it('falls back for a blank title', () => {
    expect(formatPostByAuthor(' ', 'someone')).toBe('(untitled) by @someone');
  });
});

import { describe, expect, it } from 'vitest';
import { parseAnnouncement } from '../../src/utils/announcement-links';

describe('parseAnnouncement', () => {
  it('splits text and links', () => {
    expect(
      parseAnnouncement(
        'Votes are open! [Rules](/about-weekly#voting) and [code](https://a.io/b).',
      ),
    ).toEqual([
      { text: 'Votes are open! ' },
      { text: 'Rules', href: '/about-weekly#voting' },
      { text: ' and ' },
      { text: 'code', href: 'https://a.io/b' },
      { text: '.' },
    ]);
  });

  it('keeps a message without link as is', () => {
    expect(parseAnnouncement('Hello [you] (all)')).toEqual([{ text: 'Hello [you] (all)' }]);
  });

  it.each(['javascript:alert(1)', 'http://a.io', '//a.io'])('does not link to %s', (target) => {
    const message = `[label](${target})`;
    expect(parseAnnouncement(message)).toEqual([{ text: message }]);
  });
});

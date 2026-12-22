import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatVersionMonth, renderChangelog } from '../../src/utils/changelog';

const sample = `# Changelog

Intro text.

## 2026.02

### Added

- **Search** for posts (#46).

![Search page](public/images/changelog/search.webp)

## 2026.01

### Fixed

- Countdown not reset when t < 0 & paused (#33, #41).
`;

describe('renderChangelog', () => {
  const { versions } = renderChangelog(sample);

  it('leaves out the title and introduction', () => {
    expect(versions.map((v) => v.html).join('')).not.toContain('Intro text.');
  });

  it('splits one block per version, in file order', () => {
    expect(versions.map((v) => v.id)).toEqual(['2026.02', '2026.01']);
    expect(versions[0].html).toContain('<strong>Search</strong>');
    expect(versions[0].html).not.toContain('2026.01');
  });

  it('serves images from the web root', () => {
    expect(versions[0].html).toContain('src="/images/changelog/search.webp"');
    expect(versions[0].html).toContain('alt="Search page"');
  });

  it('links pull request numbers', () => {
    expect(versions[0].html).toContain('href="https://github.com/pckerneis/BytebeatCloud/pull/46"');
    expect(versions[1].html).toContain('/pull/33"');
    expect(versions[1].html).toContain('/pull/41"');
  });

  it('escapes special characters in text', () => {
    expect(versions[1].html).toContain('t &lt; 0 &amp; paused');
  });

  it('renders the real CHANGELOG.md', () => {
    const markdown = readFileSync(join(__dirname, '../../CHANGELOG.md'), 'utf-8');
    const changelog = renderChangelog(markdown);
    expect(changelog.versions.length).toBeGreaterThan(0);
    for (const version of changelog.versions) {
      expect(version.id).toMatch(/^\d{4}\.\d{2}$/);
    }
  });
});

describe('formatVersionMonth', () => {
  it('formats a version as a month', () => {
    expect(formatVersionMonth('2025.12')).toBe('December 2025');
  });

  it('returns other names unchanged', () => {
    expect(formatVersionMonth('Unreleased')).toBe('Unreleased');
  });
});

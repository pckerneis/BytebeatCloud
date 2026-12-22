import { Marked } from 'marked';

const REPO_URL = 'https://github.com/pckerneis/BytebeatCloud';

export interface ChangelogVersion {
  /** Version name, e.g. "2026.12". */
  id: string;
  html: string;
}

export interface Changelog {
  versions: ChangelogVersion[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Images are written with paths from the repository root (`public/images/...`) so that
 * they display on GitHub. On the site, `public/` is the web root.
 */
function toSitePath(href: string): string {
  return href.replace(/^\.?\/?public\//, '/');
}

/** Turns pull request references such as "#91" into links, outside of code and links. */
function linkPullRequests(text: string): string {
  return text.replace(
    /(^|[\s(,])#(\d+)\b/g,
    (_, before: string, number: string) =>
      `${before}<a href="${REPO_URL}/pull/${number}" target="_blank" rel="noopener noreferrer">#${number}</a>`,
  );
}

function createMarked(): Marked {
  return new Marked({
    gfm: true,
    renderer: {
      image({ href, title, text }) {
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        const src = escapeHtml(toSitePath(href));
        return `<img src="${src}" alt="${escapeHtml(text)}"${titleAttr} loading="lazy" decoding="async">`;
      },
      text(token) {
        if ('tokens' in token && token.tokens) {
          return this.parser.parseInline(token.tokens);
        }
        const escaped = 'escaped' in token && token.escaped ? token.text : escapeHtml(token.text);
        return linkPullRequests(escaped);
      },
    },
  });
}

/**
 * Renders each version of CHANGELOG.md (`## YYYY.MM`) to HTML. The title and introduction
 * above the first version are written for GitHub readers and are left out.
 */
export function renderChangelog(markdown: string): Changelog {
  const marked = createMarked();
  const [, ...sections] = markdown.split(/^## /m);

  const versions = sections.map((section) => {
    const newline = section.indexOf('\n');
    const id = section.slice(0, newline).trim();
    const body = section.slice(newline + 1);
    return { id, html: marked.parse(body, { async: false }) };
  });

  return { versions };
}

/** "2026.12" → "December 2026". */
export function formatVersionMonth(id: string): string {
  const match = /^(\d{4})\.(\d{2})$/.exec(id);
  if (!match) return id;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

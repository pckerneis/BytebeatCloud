import { readFileSync } from 'node:fs';
import { highlightTree, tagHighlighter, type Highlighter } from '@lezer/highlight';
import { parser } from '@lezer/javascript';
import { auraDarkStyle } from '@uiw/codemirror-theme-aura';
import { basicDarkStyle, basicLightStyle } from '@uiw/codemirror-theme-basic';
import { githubDarkStyle } from '@uiw/codemirror-theme-github';
import { monokaiDimmedDarkStyle } from '@uiw/codemirror-theme-monokai-dimmed';
import { noctisLilacLightStyle } from '@uiw/codemirror-theme-noctis-lilac';
import { tomorrowNightBlueStyle } from '@uiw/codemirror-theme-tomorrow-night-blue';
import { describe, expect, it } from 'vitest';
import type { CodeThemeId } from '../../src/theme/codeThemes';
import { codeHighlighter } from '../../src/components/HighlightedCode';

const EDITOR_STYLES: Record<CodeThemeId, typeof auraDarkStyle> = {
  'noctis-lilac': noctisLilacLightStyle,
  aura: auraDarkStyle,
  'tomorrow-night-blue': tomorrowNightBlueStyle,
  'monokai-dimmed': monokaiDimmedDarkStyle,
  'github-dark': githubDarkStyle,
  'basic-dark': basicDarkStyle,
  'basic-light': basicLightStyle,
};

const CODE = `T=t,a=[1,2.5e3][t>>13&1],f=x=>sin(x*PI/128)*127, // comment
s="07cf"[t>>12&3],t%2?a:Math.floor(f(T)+128)&255;`;

const css = readFileSync('src/styles/components/code.css', 'utf8');

/** Class or color of each character of the code */
function highlight(highlighter: Highlighter): (string | undefined)[] {
  const result = Array<string | undefined>(CODE.length).fill(undefined);
  highlightTree(parser.parse(CODE), highlighter, (from, to, value) => result.fill(value, from, to));
  return result;
}

describe('HighlightedCode', () => {
  it.each(Object.entries(EDITOR_STYLES))('has the colors of the editor in %s', (id, styles) => {
    const block = css.split(`.code-theme-${id} {`)[1].split('}')[0];
    const colors = Object.fromEntries(
      [...block.matchAll(/--(code-\w+): (#\w+);/g)].map(([, name, color]) => [name, color]),
    );

    const expected = highlight(
      tagHighlighter(styles.map(({ tag, color }) => ({ tag, class: String(color).toLowerCase() }))),
    );
    const actual = highlight(codeHighlighter).map((name) => name && colors[name]);
    expect(actual).toEqual(expected);
  });
});

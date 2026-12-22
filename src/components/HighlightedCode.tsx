import { highlightCode, tagHighlighter, tags as t } from '@lezer/highlight';
import { parser } from '@lezer/javascript';
import { useMemo, type ReactNode } from 'react';
import { getCodeThemeId } from '../theme/codeThemes';
import { useThemeId } from '../theme/ThemeContext';

export const codeHighlighter = tagHighlighter([
  { tag: t.comment, class: 'code-comment' },
  { tag: t.keyword, class: 'code-keyword' },
  { tag: t.operator, class: 'code-operator' },
  { tag: t.separator, class: 'code-separator' },
  { tag: t.paren, class: 'code-paren' },
  { tag: [t.squareBracket, t.brace], class: 'code-bracket' },
  { tag: [t.number, t.bool, t.null, t.self], class: 'code-number' },
  { tag: [t.string, t.regexp, t.escape], class: 'code-string' },
  { tag: t.variableName, class: 'code-variable' },
  { tag: [t.function(t.variableName), t.className], class: 'code-function' },
  { tag: [t.propertyName, t.labelName], class: 'code-property' },
]);

interface HighlightedCodeProps {
  code: string;
  className?: string;
}

/** Read-only code with the colors of the editor, but without loading CodeMirror. */
export function HighlightedCode({ code, className = '' }: Readonly<HighlightedCodeProps>) {
  const codeThemeId = getCodeThemeId(useThemeId());

  const content = useMemo(() => {
    const nodes: ReactNode[] = [];
    highlightCode(
      code,
      parser.parse(code),
      codeHighlighter,
      (text, classes) =>
        nodes.push(
          classes ? (
            <span key={nodes.length} className={classes}>
              {text}
            </span>
          ) : (
            text
          ),
        ),
      () => nodes.push('\n'),
    );
    return nodes;
  }, [code]);

  return <pre className={`code code-theme-${codeThemeId} ${className}`}>{content}</pre>;
}

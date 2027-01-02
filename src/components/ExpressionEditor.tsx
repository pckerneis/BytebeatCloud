import dynamic from 'next/dynamic';
import { javascript } from '@codemirror/lang-javascript';
import { EditorView } from '@codemirror/view';
import { keymap } from '@codemirror/view';
import { linter, type Diagnostic } from '@codemirror/lint';
import { insertNewline } from '@codemirror/commands';
import { Prec } from '@codemirror/state';
import { acceptCompletion } from '@codemirror/autocomplete';
import { ValidationIssue } from '../utils/expression-validator';
import { loadExpression } from '../services/postExpressions';
import { minimizeExpression } from '../utils/minimize-expression';
import { expressionLinter } from '../utils/expression-linter';
import { bytebeatAutocompletion, closeTypedCompletion } from '../utils/expression-completions';
import { memo, useMemo, useState, useCallback } from 'react';
import { useAutocompleteMode } from '../hooks/useAutocompleteMode';
import type { AutocompleteMode } from '../model/autocompleteMode';
import { ModeOption } from '../model/expression';
import { getUiTheme } from '../theme/themes';
import { useThemeId } from '../theme/ThemeContext';

const CodeMirror = dynamic(() => import('@uiw/react-codemirror').then((mod) => mod.default), {
  ssr: false,
});

interface ExpressionEditorProps {
  value: string;
  mode: ModeOption;
  onChange: (value: string) => void;
}

const editorExtensions = (mode: ModeOption, autocompleteMode: AutocompleteMode) => [
  Prec.highest(
    keymap.of([
      { key: 'Enter', run: closeTypedCompletion },
      { key: 'Enter', run: acceptCompletion },
      { key: 'Enter', run: insertNewline },
      { key: 'Mod-Enter', run: () => true },
    ]),
  ),
  javascript(),
  EditorView.lineWrapping,
  expressionLinter(mode),
  bytebeatAutocompletion(mode, autocompleteMode),
];

const editorBasicSetup = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
  autocompletion: false,
  indentOnInput: false,
} as const;

export function ExpressionEditor({ value, mode, onChange }: ExpressionEditorProps) {
  const { autocompleteMode } = useAutocompleteMode();
  const extensions = useMemo(
    () => editorExtensions(mode, autocompleteMode),
    [mode, autocompleteMode],
  );
  const uiThemeId = useThemeId();
  const codeMirrorTheme = getUiTheme(uiThemeId).codeMirrorTheme;

  return (
    <CodeMirror
      value={value}
      height="200px"
      extensions={extensions}
      basicSetup={editorBasicSetup}
      theme={codeMirrorTheme}
      onChange={(nextValue: string) => onChange(nextValue)}
    />
  );
}

const snippetEditorExtensions = [javascript(), EditorView.lineWrapping];

const snippetEditorBasicSetup = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
  autocompletion: false,
  indentOnInput: false,
} as const;

interface SnippetCodeEditorProps {
  value: string;
  onChange: (value: string) => void;
}

export function SnippetCodeEditor({ value, onChange }: SnippetCodeEditorProps) {
  const uiThemeId = useThemeId();
  const codeMirrorTheme = getUiTheme(uiThemeId).codeMirrorTheme;

  return (
    <div className="snippet-code-editor">
      <CodeMirror
        value={value}
        height="80px"
        extensions={snippetEditorExtensions}
        basicSetup={snippetEditorBasicSetup}
        theme={codeMirrorTheme}
        onChange={(nextValue: string) => onChange(nextValue)}
      />
    </div>
  );
}

interface ReadonlyExpressionProps {
  expression: string;
  mode: ModeOption;
  /** Set when `expression` is only the beginning of the code of this post. Copying gets it all. */
  truncatedPostId?: string;
  disableCopy?: boolean;
  skipMinification?: boolean;
}

const readonlyExtensions = [javascript(), EditorView.lineWrapping];

const readonlyBasicSetup = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
} as const;

/** Safari only allows copying during a click, so it has to be given text that is still loading */
function copyLater(text: Promise<string>): Promise<void> {
  const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
}

export const ReadonlyExpression = memo(function ReadonlyExpression({
  expression,
  mode,
  disableCopy,
  skipMinification,
  truncatedPostId,
}: ReadonlyExpressionProps) {
  const minimized = useMemo(() => minimizeExpression(expression, mode), [expression, mode]);
  const [copied, setCopied] = useState(false);

  const uiThemeId = useThemeId();
  const codeMirrorTheme = getUiTheme(uiThemeId).codeMirrorTheme;

  const handleCopy = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      const copying = truncatedPostId
        ? copyLater(loadExpression({ id: truncatedPostId, expression, expression_truncated: true }))
        : navigator.clipboard.writeText(expression);
      copying
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 3000);
        })
        .catch((error) => console.warn('Error copying code', error));
    },
    [expression, truncatedPostId],
  );

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <CodeMirror
        value={skipMinification ? expression : minimized}
        height="auto"
        editable={false}
        extensions={readonlyExtensions}
        basicSetup={readonlyBasicSetup}
        theme={codeMirrorTheme}
        onChange={() => {}}
      />
      {!disableCopy && (
        <button
          onClick={handleCopy}
          style={{
            position: 'absolute',
            top: '4px',
            right: '4px',
            padding: '4px 8px',
            fontSize: '12px',
            background: 'rgba(0, 0, 0, 0.6)',
            color: '#fff',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            opacity: 0.8,
            transition: 'opacity 0.2s',
            zIndex: 10,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
          onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.8')}
        >
          {copied ? 'Copied to clipboard' : 'Copy'}
        </button>
      )}
    </div>
  );
});

interface ExpressionErrorSnippetProps {
  expression: string;
  issue: ValidationIssue;
}

export function ExpressionErrorSnippet({ expression, issue }: ExpressionErrorSnippetProps) {
  const start = issue.start;
  const end = issue.end;

  const lineStart = expression.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndRaw = expression.indexOf('\n', end);
  const lineEnd = lineEndRaw === -1 ? expression.length : lineEndRaw;

  let prevLine: string | null = null;
  if (lineStart > 0) {
    const prevEnd = lineStart - 1;
    const prevStart = expression.lastIndexOf('\n', Math.max(0, prevEnd - 1)) + 1;
    prevLine = expression.slice(prevStart, prevEnd);
  }

  let nextLine: string | null = null;
  if (lineEnd < expression.length) {
    const nextStart = lineEnd + 1;
    const nextEndRaw = expression.indexOf('\n', nextStart);
    const nextEnd = nextEndRaw === -1 ? expression.length : nextEndRaw;
    nextLine = expression.slice(nextStart, nextEnd);
  }

  const currentLine = expression.slice(lineStart, lineEnd);

  const prevText = prevLine ? `${prevLine}\n` : '';
  const nextText = nextLine ? `\n${nextLine}` : '';
  const snippet = `${prevText}${currentLine}${nextText}`;

  const offsetInSnippet = prevText.length + (start - lineStart);
  const errorLength = Math.max(0, end - start);
  const from = offsetInSnippet;
  const to = offsetInSnippet + errorLength;

  const snippetLinter = linter((): Diagnostic[] => {
    if (errorLength <= 0) return [];
    return [
      {
        from,
        to,
        message: issue.message,
        severity: 'error',
      },
    ];
  });
  const uiThemeId = useThemeId();
  const codeMirrorTheme = getUiTheme(uiThemeId).codeMirrorTheme;

  return (
    <CodeMirror
      className="expression-error-snippet"
      value={snippet}
      height="auto"
      editable={false}
      extensions={[javascript(), EditorView.lineWrapping, snippetLinter]}
      basicSetup={{
        lineNumbers: false,
        foldGutter: false,
        highlightActiveLine: false,
      }}
      theme={codeMirrorTheme}
      onChange={() => {}}
    />
  );
}

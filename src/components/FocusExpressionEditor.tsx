import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { javascript } from '@codemirror/lang-javascript';
import { EditorView } from '@codemirror/view';
import { keymap } from '@codemirror/view';
import { insertNewline } from '@codemirror/commands';
import { Prec } from '@codemirror/state';
import { acceptCompletion } from '@codemirror/autocomplete';
import { expressionLinter } from '../utils/expression-linter';
import { bytebeatAutocompletion, closeTypedCompletion } from '../utils/expression-completions';
import { useAutocompleteMode } from '../hooks/useAutocompleteMode';
import type { AutocompleteMode } from '../model/autocompleteMode';
import { ModeOption } from '../model/expression';
import { getUiTheme } from '../theme/themes';
import { useThemeId } from '../theme/ThemeContext';

const CodeMirror = dynamic(() => import('@uiw/react-codemirror').then((mod) => mod.default), {
  ssr: false,
});

interface FocusExpressionEditorProps {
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
  lineNumbers: true,
  foldGutter: true,
  highlightActiveLine: false,
  autocompletion: false,
  indentOnInput: false,
} as const;

export function FocusExpressionEditor({ value, mode, onChange }: FocusExpressionEditorProps) {
  const { autocompleteMode } = useAutocompleteMode();
  const extensions = useMemo(
    () => editorExtensions(mode, autocompleteMode),
    [mode, autocompleteMode],
  );
  const uiThemeId = useThemeId();
  const codeMirrorTheme = getUiTheme(uiThemeId).codeMirrorTheme;

  return (
    <CodeMirror
      style={{ height: '100%' }}
      value={value}
      height="100%"
      extensions={extensions}
      basicSetup={editorBasicSetup}
      theme={codeMirrorTheme}
      onChange={(nextValue: string) => onChange(nextValue)}
    />
  );
}

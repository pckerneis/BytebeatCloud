import {
  autocompletion,
  closeCompletion,
  selectedCompletion,
  type CompletionContext,
  type CompletionResult,
  type Completion,
} from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { AutocompleteMode } from '../model/autocompleteMode';
import { ModeOption } from '../model/expression';
import { C_FUNCTIONS } from './c-expression';

// All Math property names injected into the worklet expression scope
const mathNames = Object.getOwnPropertyNames(Math);

const MATH_FUNCTIONS = new Set([
  'abs',
  'acos',
  'acosh',
  'asin',
  'asinh',
  'atan',
  'atan2',
  'atanh',
  'cbrt',
  'ceil',
  'clz32',
  'cos',
  'cosh',
  'exp',
  'expm1',
  'floor',
  'fround',
  'hypot',
  'imul',
  'log',
  'log10',
  'log1p',
  'log2',
  'max',
  'min',
  'pow',
  'random',
  'round',
  'sign',
  'sin',
  'sinh',
  'sqrt',
  'tan',
  'tanh',
  'trunc',
]);

const MATH_CONSTANTS = new Set(['E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'PI', 'SQRT1_2', 'SQRT2']);

// Detail labels
const BUILTIN_DETAIL = 'bytebeat built-in';
const MATH_DETAIL = 'Math alias';

const T_COMPLETION: Completion = {
  label: 't',
  type: 'variable',
  detail: BUILTIN_DETAIL,
  info: 'Current sample index (auto-incremented)',
};

const C_COMPLETIONS: Completion[] = [
  T_COMPLETION,
  ...C_FUNCTIONS.map<Completion>((name) => ({
    label: name,
    type: 'function',
    detail: 'C function',
  })),
];

const STATIC_COMPLETIONS: Completion[] = [
  // Bytebeat-specific injected names
  T_COMPLETION,
  {
    label: 'SR',
    type: 'variable',
    detail: BUILTIN_DETAIL,
    info: 'Sample rate in Hz (e.g. 8000, 44100)',
  },
  { label: 'TAU', type: 'variable', detail: BUILTIN_DETAIL, info: '2 * Math.PI (≈6.2832)' },
  {
    label: 'int',
    type: 'function',
    detail: BUILTIN_DETAIL,
    info: 'Alias for Math.floor — truncates to integer',
  },
  // Math functions
  ...mathNames
    .filter((name) => MATH_FUNCTIONS.has(name))
    .map<Completion>((name) => ({
      label: name,
      type: 'function',
      detail: MATH_DETAIL,
    })),
  // Math constants
  ...mathNames
    .filter((name) => MATH_CONSTANTS.has(name))
    .map<Completion>((name) => ({
      label: name,
      type: 'constant',
      detail: MATH_DETAIL,
    })),
];

const FUNCBEAT_COMPLETIONS: Completion[] = STATIC_COMPLETIONS.map((completion) =>
  completion === T_COMPLETION ? { ...T_COMPLETION, info: 'Time in seconds' } : completion,
);

function getBuiltinCompletions(mode: ModeOption): Completion[] {
  if (mode === ModeOption.C) return C_COMPLETIONS;
  if (mode === ModeOption.Funcbeat) return FUNCBEAT_COMPLETIONS;
  return STATIC_COMPLETIONS;
}

// Matches declarations and bare assignments (excluding == and =>) to find user-defined names
const DECL_RE = /(?:(?:let|const|var)\s+([$\w]+))|(?:function\s+([$\w]+))|([$\w]+)\s*=(?![>=])/g;

function getUserDefinedCompletions(doc: string, cursorPos: number): Completion[] {
  const names = new Set<string>();
  let match: RegExpExecArray | null;
  DECL_RE.lastIndex = 0;
  while ((match = DECL_RE.exec(doc)) !== null) {
    const name = match[1] ?? match[2] ?? match[3];
    if (name && match.index !== cursorPos) {
      names.add(name);
    }
  }
  return Array.from(names).map((name) => ({
    label: name,
    type: 'variable',
    detail: 'user-defined',
  }));
}

function completeExpression(
  context: CompletionContext,
  builtins: Completion[],
): CompletionResult | null {
  // Match an identifier word at the cursor
  const word = context.matchBefore(/[$\w]+/);
  if (!word || (word.from === word.to && !context.explicit)) return null;

  const doc = context.state.doc.toString();
  const userCompletions = getUserDefinedCompletions(doc, word.from);

  const options = [...builtins, ...userCompletions];

  return {
    from: word.from,
    options,
    validFor: /^[$\w]*$/,
  };
}

/**
 * Enter command. When the selected suggestion is already typed in full, closes the suggestions and
 * lets the next command add a line. Without it, Enter after `t` would only close the suggestions.
 */
export function closeTypedCompletion(view: EditorView): boolean {
  const selected = selectedCompletion(view.state);
  if (!selected) return false;

  const { head } = view.state.selection.main;
  const typed = view.state.sliceDoc(0, head).match(/[$\w]+$/)?.[0];
  if (typed === selected.label) closeCompletion(view);
  return false;
}

export function bytebeatAutocompletion(
  mode: ModeOption,
  autocompleteMode: AutocompleteMode,
): Extension {
  if (autocompleteMode === 'off') return [];

  const builtins = getBuiltinCompletions(mode);
  return autocompletion({
    override: [(context) => completeExpression(context, builtins)],
    activateOnTyping: autocompleteMode === 'typing',
  });
}

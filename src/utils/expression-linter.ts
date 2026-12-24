import { linter, type Diagnostic } from '@codemirror/lint';
import { ModeOption } from '../model/expression';
import { validateExpression } from './expression-validator';

export function expressionLinter(mode: ModeOption) {
  return linter((view): Diagnostic[] => {
    const text = view.state.doc.toString();
    const trimmed = text.trim();
    if (!trimmed) {
      return [];
    }

    const result = validateExpression(text, mode);

    if (result.valid) return [];

    const issue = result.issues[0];
    if (!issue) return [];

    return [
      {
        from: issue.start,
        to: issue.end,
        message: issue.message,
        severity: 'error',
      },
    ];
  });
}

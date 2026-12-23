import { ModeOption } from '../model/expression';
import { compileC } from './c-expression';

/**
 * Code to send to the player or to the export sandbox, which only run JavaScript.
 * Throws when a C expression is invalid, so that it is never run as JavaScript.
 */
export function toPlayerCode(expression: string, mode: ModeOption): string {
  if (mode !== ModeOption.C) return expression;

  const result = compileC(expression);
  if (!result.ok) throw new Error(result.message);
  return result.js;
}

import { loadCustomThemesFromStorage } from '../model/customTheme';
import type { ThemeId } from './themeIds';

// Kept free of CodeMirror, for the pages that show code without an editor.

/** Color theme of the code. Defined for CodeMirror in themes.ts, and for HighlightedCode in code.css. */
export type CodeThemeId =
  | 'noctis-lilac'
  | 'aura'
  | 'tomorrow-night-blue'
  | 'monokai-dimmed'
  | 'github-dark'
  | 'basic-dark'
  | 'basic-light';

export const DEFAULT_CODE_THEME_ID: CodeThemeId = 'noctis-lilac';

export const CODE_THEME_BY_UI_THEME: Record<ThemeId, CodeThemeId> = {
  default: 'noctis-lilac',
  mint: 'aura',
  indigo: 'tomorrow-night-blue',
  carmine: 'monokai-dimmed',
  princess: 'noctis-lilac',
  'dark-graphite': 'basic-dark',
  'dark-minimal': 'aura',
  'dark-cyber': 'aura',
  oled: 'github-dark',
};

export function getCodeThemeId(uiThemeId: string): string {
  return (
    CODE_THEME_BY_UI_THEME[uiThemeId as ThemeId] ??
    loadCustomThemesFromStorage().find((theme) => theme.id === uiThemeId)?.codeMirrorThemeId ??
    DEFAULT_CODE_THEME_ID
  );
}

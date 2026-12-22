import { createContext, useContext } from 'react';
import { DEFAULT_THEME_ID } from './themeIds';

export const ThemeContext = createContext<string>(DEFAULT_THEME_ID);

export function useThemeId(): string {
  return useContext(ThemeContext);
}

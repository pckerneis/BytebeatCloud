/**
 * - `typing`: suggestions open while typing, and with Ctrl+Space
 * - `shortcut`: suggestions open with Ctrl+Space only
 * - `off`: no suggestions
 */
export type AutocompleteMode = 'typing' | 'shortcut' | 'off';

export const DEFAULT_AUTOCOMPLETE_MODE: AutocompleteMode = 'shortcut';

export interface AutocompleteOption {
  value: AutocompleteMode;
  label: string;
}

const ALL_OPTIONS: AutocompleteOption[] = [
  { value: 'typing', label: 'While typing' },
  { value: 'shortcut', label: 'With Ctrl+Space only' },
  { value: 'off', label: 'Off' },
];

export function parseAutocompleteMode(stored: string | null): AutocompleteMode {
  return ALL_OPTIONS.find((option) => option.value === stored)?.value ?? DEFAULT_AUTOCOMPLETE_MODE;
}

/** Phones rarely have a keyboard, so the shortcut is not offered there. */
export function autocompleteOptions(isPhone: boolean): AutocompleteOption[] {
  return isPhone ? ALL_OPTIONS.filter((option) => option.value !== 'shortcut') : ALL_OPTIONS;
}

/** The option to show as selected. Without a keyboard, `shortcut` amounts to `off`. */
export function displayedAutocompleteMode(
  mode: AutocompleteMode,
  isPhone: boolean,
): AutocompleteMode {
  return isPhone && mode === 'shortcut' ? 'off' : mode;
}

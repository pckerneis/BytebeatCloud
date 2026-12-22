import { KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';

export interface Suggestion {
  value: string;
  label: string;
  /** Second line, to tell apart suggestions with the same label */
  detail?: string;
}

interface SuggestInputProps {
  id: string;
  label: string;
  placeholder?: string;
  text: string;
  error?: string;
  /** Values already picked, shown above the field */
  children?: ReactNode;
  fetchSuggestions: (text: string) => Promise<Suggestion[]>;
  onTextChange: (text: string) => void;
  onPick: (suggestion: Suggestion) => void;
}

const DEBOUNCE_MS = 250;
const MIN_LENGTH = 2;

/** A text field with suggestions fetched while typing. */
export function SuggestInput({
  id,
  label,
  placeholder,
  text,
  error,
  children,
  fetchSuggestions,
  onTextChange,
  onPick,
}: Readonly<SuggestInputProps>) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const requestRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    requestRef.current += 1;
    setSuggestions([]);
    setSelectedIndex(-1);
  };

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const handleChange = (newText: string) => {
    onTextChange(newText);
    close();
    if (newText.trim().length < MIN_LENGTH) return;

    const request = requestRef.current;
    timerRef.current = setTimeout(async () => {
      const results = await fetchSuggestions(newText.trim());
      if (request === requestRef.current) setSuggestions(results);
    }, DEBOUNCE_MS);
  };

  const pick = (suggestion: Suggestion) => {
    close();
    onPick(suggestion);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Without a selected suggestion, Enter submits the form
      if (suggestions[selectedIndex]) {
        e.preventDefault();
        pick(suggestions[selectedIndex]);
      } else {
        close();
      }
    } else if (e.key === 'Escape') {
      close();
    } else if (suggestions.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const start = selectedIndex === -1 && step === -1 ? 0 : selectedIndex;
      setSelectedIndex((start + step + suggestions.length) % suggestions.length);
    }
  };

  const listId = `${id}-suggestions`;
  const errorId = `${id}-error`;
  const isOpen = suggestions.length > 0;

  return (
    <div className="search-filter">
      <label htmlFor={id}>{label}</label>
      {children}
      <div className="autocomplete-input-wrapper">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-activedescendant={selectedIndex >= 0 ? `${listId}-${selectedIndex}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={placeholder}
          value={text}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={close}
        />
        {isOpen && (
          // Keep the focus in the field, otherwise its blur event comes before the click
          <div
            id={listId}
            role="listbox"
            aria-label={label}
            className="autocomplete-dropdown"
            onMouseDown={(e) => e.preventDefault()}
          >
            {suggestions.map((suggestion, index) => (
              <div
                key={suggestion.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === selectedIndex}
                className={`autocomplete-item ${index === selectedIndex ? 'selected' : ''}`}
                onClick={() => pick(suggestion)}
                onMouseEnter={() => setSelectedIndex(index)}
              >
                {suggestion.label}
                {suggestion.detail && (
                  <div className="autocomplete-item-detail">{suggestion.detail}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p id={errorId} className="search-filter-error">
          {error}
        </p>
      )}
    </div>
  );
}

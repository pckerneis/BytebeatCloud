import { useEffect, useRef, useState } from 'react';
import { useAutocompleteMode } from '../hooks/useAutocompleteMode';
import { autocompleteOptions, displayedAutocompleteMode } from '../model/autocompleteMode';
import { isPhone } from '../utils/is-phone';

/** Button that opens the preferences of the code editor */
export function EditorSettingsMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      buttonRef.current?.focus();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="editor-settings" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className="editor-tool"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Editor settings"
        aria-expanded={isOpen}
        title="Editor settings"
      >
        ⚙<span className="sm-hidden"> Editor</span>
      </button>
      {isOpen && (
        <div className="editor-settings-panel">
          <AutocompleteSetting />
        </div>
      )}
    </div>
  );
}

function AutocompleteSetting() {
  const { autocompleteMode, setAutocompleteMode } = useAutocompleteMode();
  // Only rendered once the menu is open, so never in the static HTML
  const [phone] = useState(isPhone);
  const selected = displayedAutocompleteMode(autocompleteMode, phone);

  return (
    <fieldset>
      <legend>Autocomplete</legend>
      {autocompleteOptions(phone).map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name="editor-autocomplete"
            checked={selected === option.value}
            onChange={() => setAutocompleteMode(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

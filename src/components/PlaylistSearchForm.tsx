import { FormEvent, useEffect, useState } from 'react';

interface PlaylistSearchFormProps {
  /** The search currently applied */
  value: string;
  onSubmit: (text: string) => void;
}

export function PlaylistSearchForm({ value, onSubmit }: Readonly<PlaylistSearchFormProps>) {
  const [text, setText] = useState(value);

  // Follow the applied search: browser history
  useEffect(() => {
    setText(value);
  }, [value]);

  const handleChange = (next: string) => {
    setText(next);
    // Emptying the field brings back all playlists
    if (!next && value) onSubmit('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(text.trim());
  };

  return (
    <form onSubmit={handleSubmit} role="search" className="search-form">
      <input
        type="search"
        className="search-input"
        aria-label="Search playlists"
        placeholder="Search playlists…"
        maxLength={100}
        value={text}
        onChange={(e) => handleChange(e.target.value)}
      />
      <button type="submit" className="button primary">
        Search
      </button>
    </form>
  );
}

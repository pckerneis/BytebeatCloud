import { FormEvent, useEffect, useState } from 'react';
import { MODE_FILTERS } from '../model/expression';
import { CATEGORY_FILTERS } from '../model/postCategory';
import {
  addUsernames,
  countActiveFilters,
  parseForkOf,
  type SearchFilters,
} from '../model/searchFilters';
import { suggestAuthors, suggestForkSources } from '../services/searchClient';
import { OptionFilter } from './OptionFilter';
import { SuggestInput } from './SuggestInput';

interface SearchFormProps {
  /** The filters currently applied */
  filters: SearchFilters;
  /** What to show for filters.forkOf, which can be the id of a post */
  forkOfLabel?: string;
  placeholder: string;
  autoFocus?: boolean;
  onSubmit: (filters: SearchFilters) => void;
}

/** The search field and its filters. Nothing is applied until the form is submitted. */
export function SearchForm({
  filters,
  forkOfLabel = '',
  placeholder,
  autoFocus,
  onSubmit,
}: Readonly<SearchFormProps>) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const [authorText, setAuthorText] = useState('');
  // null while the field shows the applied filter
  const [forkOfText, setForkOfText] = useState<string | null>(null);
  const [forkOfError, setForkOfError] = useState('');

  const activeFilters = countActiveFilters(filters);
  const update = (changes: Partial<SearchFilters>) => setDraft((prev) => ({ ...prev, ...changes }));

  // Follow the applied filters: removed chip, browser history
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(filters);
    setAuthorText('');
    setForkOfText(null);
    setForkOfError('');
  }, [filters]);

  const handleAuthorChange = (text: string) => {
    // A comma or a space ends a name
    const end = Math.max(text.lastIndexOf(','), text.lastIndexOf(' ')) + 1;
    if (end > 0) update({ by: addUsernames(draft.by, text.slice(0, end)) });
    setAuthorText(text.slice(end));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (forkOfText?.trim() && !draft.forkOf) {
      setForkOfError('Pick a post from the list, paste its link, or type @username.');
      setIsOpen(true);
      return;
    }
    setIsOpen(false);
    onSubmit({
      ...draft,
      terms: draft.terms.trim(),
      by: addUsernames(draft.by, authorText),
    });
  };

  const handleForkOfChange = (text: string) => {
    setForkOfText(text);
    setForkOfError('');
    update({ forkOf: parseForkOf(text) ?? '' });
  };

  return (
    <form onSubmit={handleSubmit} role="search">
      <div className="search-form">
        <input
          type="search"
          className="search-input"
          aria-label="Search posts"
          placeholder={placeholder}
          value={draft.terms}
          onChange={(e) => update({ terms: e.target.value })}
          autoFocus={autoFocus}
        />
        <button type="submit" className="button primary">
          Search
        </button>
        <button
          type="button"
          className="button secondary"
          aria-expanded={isOpen}
          aria-controls="search-filters"
          onClick={() => setIsOpen(!isOpen)}
        >
          Filters{activeFilters > 0 && ` (${activeFilters})`}
        </button>
      </div>

      {isOpen && (
        <div id="search-filters" className="search-filters">
          <SuggestInput
            id="filter-author"
            label="Authors"
            placeholder={draft.by.length > 0 ? 'Add…' : '@username'}
            tags={draft.by}
            text={authorText}
            fetchSuggestions={suggestAuthors}
            onTextChange={handleAuthorChange}
            onPick={({ value }) => {
              update({ by: addUsernames(draft.by, value) });
              setAuthorText('');
            }}
            onRemoveTag={(username) => update({ by: draft.by.filter((name) => name !== username) })}
          />
          <SuggestInput
            id="filter-fork-of"
            label="Fork of"
            placeholder="@username or post title"
            text={forkOfText ?? forkOfLabel}
            error={forkOfError}
            fetchSuggestions={suggestForkSources}
            onTextChange={handleForkOfChange}
            onPick={({ value, label }) => {
              setForkOfText(label);
              setForkOfError('');
              update({ forkOf: value });
            }}
          />
          <div className="search-filter">
            <label htmlFor="filter-period">Published</label>
            <select
              id="filter-period"
              value={draft.period}
              onChange={(e) =>
                update({ period: e.target.value as SearchFilters['period'], from: '', to: '' })
              }
            >
              <option value="">Any time</option>
              <option value="week">Past week</option>
              <option value="month">Past month</option>
              <option value="year">Past year</option>
              <option value="custom">Custom dates…</option>
            </select>
          </div>
          <div className="search-filter">
            <label htmlFor="filter-type">Type</label>
            <select
              id="filter-type"
              value={draft.type}
              onChange={(e) => update({ type: e.target.value as SearchFilters['type'] })}
            >
              <option value="">All posts</option>
              <option value="original">Originals only</option>
              <option value="fork">Forks only</option>
            </select>
          </div>
          {draft.period === 'custom' && (
            <>
              <div className="search-filter">
                <label htmlFor="filter-from">From</label>
                <input
                  id="filter-from"
                  type="date"
                  max={draft.to || undefined}
                  value={draft.from}
                  onChange={(e) => update({ from: e.target.value })}
                />
              </div>
              <div className="search-filter">
                <label htmlFor="filter-to">To</label>
                <input
                  id="filter-to"
                  type="date"
                  min={draft.from || undefined}
                  value={draft.to}
                  onChange={(e) => update({ to: e.target.value })}
                />
              </div>
            </>
          )}
          <div className="search-filter search-filter-wide">
            <span>Category</span>
            <OptionFilter
              label="Category"
              options={CATEGORY_FILTERS}
              value={draft.categories}
              onChange={(categories) => update({ categories })}
            />
          </div>
          <div className="search-filter search-filter-wide">
            <span>Mode</span>
            <OptionFilter
              label="Mode"
              options={MODE_FILTERS}
              value={draft.modes}
              onChange={(modes) => update({ modes })}
            />
          </div>
          <button type="submit" className="button primary search-filters-apply">
            Apply filters
          </button>
        </div>
      )}
    </form>
  );
}

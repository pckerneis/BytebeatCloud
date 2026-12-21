import { parseForkOf, type SearchFilters } from '../model/searchFilters';
import { suggestAuthors, suggestForkSources } from '../services/searchClient';
import { SuggestInput } from './SuggestInput';

interface SearchFiltersPanelProps {
  id: string;
  filters: SearchFilters;
  /** What to show for filters.forkOf, which can be the id of a post */
  forkOfLabel: string;
  onChange: (changes: Partial<SearchFilters>) => void;
}

export function SearchFiltersPanel({
  id,
  filters,
  forkOfLabel,
  onChange,
}: Readonly<SearchFiltersPanelProps>) {
  const handleForkOfSubmit = (text: string) => {
    const forkOf = text === '' ? '' : parseForkOf(text);
    if (forkOf === null) return 'Pick a post from the list, paste its link, or type @username.';
    onChange({ forkOf });
  };

  return (
    <div id={id} className="search-filters">
      <SuggestInput
        id="filter-author"
        label="Author"
        placeholder="@username"
        value={filters.by && `@${filters.by}`}
        fetchSuggestions={suggestAuthors}
        onPick={(by) => onChange({ by })}
        onSubmit={(text) => {
          onChange({ by: text.replace(/^@/, '') });
          return undefined;
        }}
      />
      <SuggestInput
        id="filter-fork-of"
        label="Fork of"
        placeholder="@username or post title"
        value={forkOfLabel}
        fetchSuggestions={suggestForkSources}
        onPick={(forkOf) => onChange({ forkOf })}
        onSubmit={handleForkOfSubmit}
      />
      <div className="search-filter">
        <label htmlFor="filter-period">Published</label>
        <select
          id="filter-period"
          value={filters.period}
          onChange={(e) =>
            onChange({ period: e.target.value as SearchFilters['period'], from: '', to: '' })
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
          value={filters.type}
          onChange={(e) => onChange({ type: e.target.value as SearchFilters['type'] })}
        >
          <option value="">All posts</option>
          <option value="original">Originals only</option>
          <option value="fork">Forks only</option>
        </select>
      </div>
      {filters.period === 'custom' && (
        <>
          <div className="search-filter">
            <label htmlFor="filter-from">From</label>
            <input
              id="filter-from"
              type="date"
              max={filters.to || undefined}
              value={filters.from}
              onChange={(e) => onChange({ period: 'custom', from: e.target.value })}
            />
          </div>
          <div className="search-filter">
            <label htmlFor="filter-to">To</label>
            <input
              id="filter-to"
              type="date"
              min={filters.from || undefined}
              value={filters.to}
              onChange={(e) => onChange({ period: 'custom', to: e.target.value })}
            />
          </div>
        </>
      )}
    </div>
  );
}

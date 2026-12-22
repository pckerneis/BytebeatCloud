import { CATEGORY_FILTERS, toggleCategory, type CategoryFilterValue } from '../model/postCategory';

interface CategoryFilterProps {
  /** Empty for all posts, with or without a category */
  value: CategoryFilterValue[];
  onChange: (categories: CategoryFilterValue[]) => void;
  label?: string;
}

export function CategoryFilter({
  value,
  onChange,
  label = 'Categories',
}: Readonly<CategoryFilterProps>) {
  return (
    <div className="category-filter" role="group" aria-label={label}>
      <button type="button" aria-pressed={value.length === 0} onClick={() => onChange([])}>
        All
      </button>
      {CATEGORY_FILTERS.map((filter) => (
        <button
          key={filter.value}
          type="button"
          aria-pressed={value.includes(filter.value)}
          onClick={() => onChange(toggleCategory(value, filter.value))}
        >
          {filter.label}
        </button>
      ))}
    </div>
  );
}

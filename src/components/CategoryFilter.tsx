import {
  POST_CATEGORIES,
  getCategoryLabel,
  toggleCategory,
  type PostCategory,
} from '../model/postCategory';

interface CategoryFilterProps {
  /** Empty for all posts, with or without a category */
  value: PostCategory[];
  onChange: (categories: PostCategory[]) => void;
}

export function CategoryFilter({ value, onChange }: Readonly<CategoryFilterProps>) {
  return (
    <div className="category-filter">
      <div className="category-filter-buttons" role="group" aria-label="Categories">
        <button type="button" aria-pressed={value.length === 0} onClick={() => onChange([])}>
          All
        </button>
        {POST_CATEGORIES.map((category) => (
          <button
            key={category.value}
            type="button"
            aria-pressed={value.includes(category.value)}
            onClick={() => onChange(toggleCategory(value, category.value))}
          >
            {category.label}
          </button>
        ))}
      </div>
      {value.length > 0 && (
        <p className="secondary-text smaller">
          Showing {value.map(getCategoryLabel).join(' + ')}. Posts without a category are hidden.
        </p>
      )}
    </div>
  );
}

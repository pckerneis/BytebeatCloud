import { POST_CATEGORIES, type PostCategory } from '../model/postCategory';

interface CategoryFieldProps {
  value: PostCategory | null;
  onChange: (category: PostCategory | null) => void;
}

export function CategoryField({ value, onChange }: Readonly<CategoryFieldProps>) {
  return (
    <fieldset className="category-field">
      <legend>Category (optional)</legend>
      <div className="category-options">
        {POST_CATEGORIES.map((category) => (
          <label key={category.value} className="category-option">
            <input
              type="radio"
              name="category"
              value={category.value}
              checked={value === category.value}
              onChange={() => onChange(category.value)}
            />
            <span>
              <strong>{category.label}</strong>
              <span className="category-description">{category.description}</span>
            </span>
          </label>
        ))}
      </div>
      {value && (
        <button type="button" className="category-remove" onClick={() => onChange(null)}>
          Remove category
        </button>
      )}
    </fieldset>
  );
}

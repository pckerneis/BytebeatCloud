import { useId } from 'react';
import { POST_CATEGORIES, type PostCategory } from '../model/postCategory';

interface CategoryFieldProps {
  value: PostCategory | null;
  onChange: (category: PostCategory | null) => void;
}

const OPTIONS = [{ value: null, label: 'None', description: '' }, ...POST_CATEGORIES];

export function CategoryField({ value, onChange }: Readonly<CategoryFieldProps>) {
  const labelId = useId();
  const description = OPTIONS.find((option) => option.value === value)?.description;

  return (
    <div className="category-field" role="radiogroup" aria-labelledby={labelId}>
      <div className="category-options">
        <span id={labelId}>Category</span>
        {OPTIONS.map((option) => (
          <label key={option.label} className="category-option" title={option.description}>
            <input
              type="radio"
              name="category"
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {description && <p className="category-description">{description}</p>}
    </div>
  );
}

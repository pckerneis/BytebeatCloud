import { toggleOption, type FilterOption } from '../model/filterOptions';

interface OptionFilterProps<T extends string> {
  options: FilterOption<T>[];
  /** Empty for all posts */
  value: T[];
  onChange: (value: T[]) => void;
  label: string;
}

/** Buttons to filter posts by one or more options */
export function OptionFilter<T extends string>({
  options,
  value,
  onChange,
  label,
}: Readonly<OptionFilterProps<T>>) {
  return (
    <div className="option-filter" role="group" aria-label={label}>
      <button type="button" aria-pressed={value.length === 0} onClick={() => onChange([])}>
        All
      </button>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value.includes(option.value)}
          onClick={() => onChange(toggleOption(options, value, option.value))}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

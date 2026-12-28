/** A few choices side by side, one of them chosen. */
export function ShareSegmented<T extends string>({
  label,
  options,
  value,
  isTall = false,
  onChange
}: {
  label: string
  options: readonly { value: T; label: string; hint?: string }[]
  /** Undefined when it is none of them. */
  value: T | undefined
  isTall?: boolean
  onChange: (value: T) => void
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label={label}
      className={isTall ? 'share-segmented is-tall' : 'share-segmented'}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.hint}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

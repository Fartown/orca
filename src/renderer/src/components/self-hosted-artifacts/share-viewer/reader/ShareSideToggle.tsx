import type { ReactNode } from 'react'
import { ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** Opens and closes a side from the same place, in the margin outside of its panel. */
export function ShareSideToggle({
  side,
  label,
  isOpen,
  onToggle,
  children
}: {
  side: 'left' | 'right'
  label: string
  isOpen: boolean
  onToggle: () => void
  /** What stands for the panel while it is closed. */
  children: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const Close = side === 'left' ? ChevronsLeft : ChevronsRight
  const action = isOpen
    ? t('markdownReader.page.closePanel', 'Close {{name}}', { name: label })
    : t('markdownReader.page.openPanel', 'Open {{name}}', { name: label })
  return (
    <button
      type="button"
      data-share-panel-toggle
      className={`share-side-toggle is-${side}`}
      aria-label={action}
      aria-expanded={isOpen}
      title={isOpen ? action : undefined}
      onClick={onToggle}
    >
      {isOpen ? (
        <Close aria-hidden />
      ) : (
        <>
          {children}
          {label}
        </>
      )}
    </button>
  )
}

import type { ReactNode } from 'react'
import { ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import './side-toggle.css'

/** Opens and closes a side from the same place, in the margin outside of its panel. */
export function SideToggle({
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
    ? t('markdownReader.closePanel', 'Close {{name}}', { name: label })
    : t('markdownReader.openPanel', 'Open {{name}}', { name: label })
  return (
    <button
      type="button"
      data-share-panel-toggle
      className={`markdown-reader-side-toggle is-${side}`}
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

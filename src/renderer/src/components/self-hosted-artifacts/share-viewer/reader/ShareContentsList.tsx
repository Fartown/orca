import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { CommentIcon } from '@/components/markdown-reader/notes/CommentIcon'
import { ChevronRight } from 'lucide-react'
import type { MarkdownTocItem } from '@/components/editor/markdown/navigation/markdown-table-of-contents'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

type Row = {
  item: MarkdownTocItem
  depth: number
  isActive: boolean
  /** Undefined for a heading with nothing below it. */
  isFolded: boolean | undefined
  comments: number
}

const holds = (item: MarkdownTocItem, id: string | undefined): boolean =>
  item.id === id || item.children.some((child) => holds(child, id))

const totalOf = (item: MarkdownTocItem, counts: ReadonlyMap<string, number>): number =>
  item.children.reduce((sum, child) => sum + totalOf(child, counts), counts.get(item.id) ?? 0)

function rowsOf(
  items: readonly MarkdownTocItem[],
  topLevel: number,
  folded: ReadonlySet<string>,
  activeId: string | undefined,
  counts: ReadonlyMap<string, number>
): Row[] {
  return items.flatMap((item) => {
    const isFolded = item.children.length > 0 ? folded.has(item.id) : undefined
    return [
      {
        item,
        depth: item.level - topLevel,
        isFolded,
        isActive: isFolded ? holds(item, activeId) : item.id === activeId,
        comments: isFolded ? totalOf(item, counts) : (counts.get(item.id) ?? 0)
      },
      ...(isFolded ? [] : rowsOf(item.children, topLevel, folded, activeId, counts))
    ]
  })
}

/** By itself, so that a scroll draws only the two rows whose state changed. */
const ContentsRow = memo(function ContentsRow({
  id,
  title,
  depth,
  isFlat,
  isActive,
  isFolded,
  comments,
  onFold,
  onNavigate
}: Omit<Row, 'item'> & {
  id: string
  title: string
  isFlat: boolean
  onFold: (id: string) => void
  onNavigate: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (isActive) {
      ref.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [isActive])
  return (
    <li
      ref={ref}
      className={cn(
        'share-contents-row',
        isActive && 'is-active',
        depth > 0 ? 'is-nested' : isFolded === false && 'has-parts'
      )}
      style={{ paddingLeft: (isFlat ? 12 : 8) + depth * 14 }}
    >
      {isFolded === undefined ? (
        isFlat ? null : (
          <span className="share-fold" aria-hidden />
        )
      ) : (
        <button
          type="button"
          className="share-fold"
          aria-expanded={!isFolded}
          aria-label={
            isFolded
              ? t('markdownReader.expand', 'Expand {{name}}', { name: title })
              : t('markdownReader.collapse', 'Collapse {{name}}', { name: title })
          }
          onClick={() => onFold(id)}
        >
          <ChevronRight aria-hidden />
        </button>
      )}
      <a
        href={`#${encodeURIComponent(id)}`}
        title={title}
        aria-current={isActive ? 'location' : undefined}
        onClick={(event) => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
            event.preventDefault()
            onNavigate(id)
          }
        }}
      >
        <span>{title}</span>
        <OpenComments count={comments} />
      </a>
    </li>
  )
})

export function OpenComments({ count }: { count: number }): React.JSX.Element | null {
  const t = useTranslate()
  return count > 0 ? (
    <span
      className="share-row-comments"
      title={t('markdownReader.openNotes', '{{count}} open comments', {
        count,
        defaultValue_one: '{{count}} open comment'
      })}
    >
      <CommentIcon aria-hidden />
      {count}
    </span>
  ) : null
}

export function ShareContentsList({
  contents,
  activeId,
  counts,
  onNavigate
}: {
  contents: readonly MarkdownTocItem[]
  activeId: string | undefined
  /** Comments that wait, by the heading they are under. */
  counts: ReadonlyMap<string, number>
  onNavigate: (id: string) => void
}): React.JSX.Element {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const rows = useMemo(
    () =>
      rowsOf(contents, Math.min(...contents.map(({ level }) => level)), folded, activeId, counts),
    [contents, folded, activeId, counts]
  )
  const [onFold] = useState(() => (id: string): void => {
    setFolded((prior) => {
      const next = new Set(prior)
      if (!next.delete(id)) {
        next.add(id)
      }
      return next
    })
  })
  const isFlat = contents.every(({ children }) => children.length === 0)
  return (
    <ul className="share-rows">
      {rows.map(({ item, ...row }) => (
        <ContentsRow
          key={item.id}
          id={item.id}
          title={item.title}
          isFlat={isFlat}
          onFold={onFold}
          onNavigate={onNavigate}
          {...row}
        />
      ))}
    </ul>
  )
}

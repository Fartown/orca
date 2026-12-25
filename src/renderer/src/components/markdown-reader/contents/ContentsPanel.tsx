import { useMemo, useState } from 'react'
import { ChevronRight, ListCollapse } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { isOpenNote } from '../../../../../shared/markdown-reader/note-thread'
import type {
  MarkdownTocItem,
  MarkdownTocLevel
} from '../../editor/markdown/navigation/markdown-table-of-contents'
import {
  collapseMarkdownTocToLevel,
  isMarkdownTocItemExpanded,
  toggleMarkdownTocCollapsedId
} from '../../editor/markdown/navigation/markdown-toc-collapse-state'
import { PanelList, type ListPlace } from '../layout/PanelList'
import type { ReaderView } from '../reader-session'
import { useActiveHeading } from './use-active-heading'

type Row = { item: MarkdownTocItem; depth: number }

const rowKey = ({ item }: Row): string => item.id

/** Which headings are folded, null until one is, and where the list is. */
type Kept = { folded: ReadonlySet<string> | null; place: ListPlace }
/** For as long as the window is open. */
const kept = new Map<string, Kept>()
const NONE: ReadonlySet<string> = new Set()

function keptOf(documentKey: string): Kept {
  const state = kept.get(documentKey) ?? { folded: null, place: { top: 0 } }
  kept.set(documentKey, state)
  return state
}

const LEVELS: readonly MarkdownTocLevel[] = [1, 2, 3]
const ALL_LEVELS: MarkdownTocLevel = 6

export const flatHeadings = (items: readonly MarkdownTocItem[]): MarkdownTocItem[] =>
  items.flatMap((item) => [item, ...flatHeadings(item.children)])

function rowsOf(items: readonly MarkdownTocItem[], folded: ReadonlySet<string>, depth = 0): Row[] {
  return items.flatMap((item) => [
    { item, depth },
    ...(isMarkdownTocItemExpanded(folded, item) ? rowsOf(item.children, folded, depth + 1) : [])
  ])
}

/** Notes that wait, for each heading that is listed: those below one that is folded are on it. */
function notesByHeading(view: ReaderView): Map<string, number> {
  const counts = new Map<string, number>()
  for (const note of view.notes?.notes ?? []) {
    const heading = isOpenNote(note) ? view.headingOfNote(note) : undefined
    if (heading !== undefined) {
      counts.set(heading, (counts.get(heading) ?? 0) + 1)
    }
  }
  return counts
}

const totalIn = (counts: ReadonlyMap<string, number>, item: MarkdownTocItem): number =>
  item.children.reduce((sum, child) => sum + totalIn(counts, child), counts.get(item.id) ?? 0)

/** The heading that is listed for `id`: itself, or the folded one that it is in. */
function listedFor(
  items: readonly MarkdownTocItem[],
  folded: ReadonlySet<string>,
  id: string | undefined
): string | undefined {
  for (const item of items) {
    if (item.id === id) {
      return item.id
    }
    const below = listedFor(item.children, folded, id)
    if (below !== undefined) {
      return isMarkdownTocItemExpanded(folded, item) ? below : item.id
    }
  }
  return undefined
}

export function ContentsPanel({
  view,
  documentKey,
  onNavigate
}: {
  view: ReaderView
  documentKey: string
  onNavigate: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { contents, isLong } = view
  const [{ folded: chosen, place }, setKept] = useState(() => keptOf(documentKey))
  const folded = useMemo(
    () => chosen ?? (isLong ? collapseMarkdownTocToLevel(contents, 2) : NONE),
    [chosen, contents, isLong]
  )
  const fold = (next: ReadonlySet<string>): void => {
    const state = { folded: next, place }
    kept.set(documentKey, state)
    setKept(state)
  }
  const reading = useActiveHeading(view)
  const active = useMemo(() => listedFor(contents, folded, reading), [contents, folded, reading])
  const rows = useMemo(() => rowsOf(contents, folded), [contents, folded])
  const counts = useMemo(() => notesByHeading(view), [view])
  const hasFolds = contents.some((item) => item.children.length > 0)
  if (contents.length === 0) {
    return (
      <p className="markdown-reader-empty">
        {t('markdownReader.contents.none', 'No headings in this document')}
      </p>
    )
  }
  return (
    <>
      {hasFolds ? (
        <div className="markdown-reader-levels">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('markdownReader.contents.levels', 'Show headings to a level')}
                title={t('markdownReader.contents.levels', 'Show headings to a level')}
              >
                <ListCollapse />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {LEVELS.map((level) => (
                <DropdownMenuItem
                  key={level}
                  onSelect={() => fold(collapseMarkdownTocToLevel(contents, level))}
                >
                  {t('markdownReader.contents.toLevel', 'To level {{level}}', { level })}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem
                onSelect={() => fold(collapseMarkdownTocToLevel(contents, ALL_LEVELS))}
              >
                {t('markdownReader.contents.all', 'All levels')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
      <PanelList
        label={t('markdownReader.contents.title', 'Contents')}
        rows={rows}
        keyOf={rowKey}
        activeKey={active}
        place={place}
      >
        {({ item, depth }) => {
          const isExpanded = isMarkdownTocItemExpanded(folded, item)
          const count = isExpanded ? (counts.get(item.id) ?? 0) : totalIn(counts, item)
          return (
            <div
              className={cn('markdown-reader-row', item.id === active && 'is-active')}
              style={{ paddingLeft: 6 + depth * 12 }}
            >
              {item.children.length > 0 ? (
                <button
                  type="button"
                  className="markdown-reader-fold"
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded
                      ? t('markdownReader.collapse', 'Collapse {{name}}', { name: item.title })
                      : t('markdownReader.expand', 'Expand {{name}}', { name: item.title })
                  }
                  onClick={() => fold(toggleMarkdownTocCollapsedId(folded, item.id))}
                >
                  <ChevronRight className={cn('size-3', isExpanded && 'rotate-90')} />
                </button>
              ) : hasFolds ? (
                <span className="markdown-reader-fold" aria-hidden />
              ) : null}
              <button
                type="button"
                className="markdown-reader-row-name"
                aria-current={item.id === active ? 'location' : undefined}
                title={item.title}
                onClick={() => onNavigate(item.id)}
              >
                {item.title}
              </button>
              {count > 0 ? (
                <span
                  className="markdown-reader-count"
                  title={t('markdownReader.openNotes', '{{count}} open comments', {
                    count,
                    defaultValue_one: '{{count}} open comment'
                  })}
                >
                  {count}
                </span>
              ) : null}
            </div>
          )
        }}
      </PanelList>
    </>
  )
}

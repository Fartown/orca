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
import { PanelList } from '../layout/PanelList'
import { OpenNoteCount } from '../notes/OpenNoteCount'
import type { ReaderView } from '../reader-session'

const rowKey = ({ id }: MarkdownTocItem): string => id

/** Which headings the reader folded, for as long as the window is open. */
const kept = new Map<string, ReadonlySet<string>>()
const NONE: ReadonlySet<string> = new Set()
/** And the space below it. */
const ROW_HEIGHT = 31

const LEVELS: readonly MarkdownTocLevel[] = [1, 2, 3]
const ALL_LEVELS: MarkdownTocLevel = 6

function rowsOf(items: readonly MarkdownTocItem[], folded: ReadonlySet<string>): MarkdownTocItem[] {
  return items.flatMap((item) => [
    item,
    ...(isMarkdownTocItemExpanded(folded, item) ? rowsOf(item.children, folded) : [])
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

const levelsOf = (items: readonly MarkdownTocItem[]): number[] =>
  items.flatMap(({ level, children }) => [level, ...levelsOf(children)])

export function ContentsPanel({
  view,
  contents,
  reading,
  documentKey,
  onNavigate
}: {
  view: ReaderView
  /** Without the title of the document, which is above its text. */
  contents: MarkdownTocItem[]
  /** The heading that is read now. */
  reading: string | undefined
  documentKey: string
  onNavigate: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { isLong } = view
  const [chosen, setChosen] = useState(() => kept.get(documentKey) ?? null)
  const folded = useMemo(
    () => chosen ?? (isLong ? collapseMarkdownTocToLevel(contents, 2) : NONE),
    [chosen, contents, isLong]
  )
  const fold = (next: ReadonlySet<string>): void => {
    kept.set(documentKey, next)
    setChosen(next)
  }
  const active = useMemo(() => listedFor(contents, folded, reading), [contents, folded, reading])
  const rows = useMemo(() => rowsOf(contents, folded), [contents, folded])
  const counts = useMemo(() => notesByHeading(view), [view])
  const hasFolds = contents.some((item) => item.children.length > 0)
  const [topLevel, isFlat] = useMemo(() => {
    const levels = levelsOf(contents)
    const top = Math.min(...levels)
    return [top, levels.every((level) => level === top)]
  }, [contents])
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
              {LEVELS.filter((level) => level >= topLevel).map((level) => (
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
        rowHeight={ROW_HEIGHT}
        activeKey={active}
      >
        {(item) => {
          const isExpanded = isMarkdownTocItemExpanded(folded, item)
          const count = isExpanded ? (counts.get(item.id) ?? 0) : totalIn(counts, item)
          return (
            <div
              className={cn(
                'markdown-reader-row is-heading',
                item.level > topLevel
                  ? 'is-nested'
                  : item.children.length > 0 && isExpanded && 'is-expanded',
                item.id === active && 'is-active'
              )}
              style={{ paddingLeft: (isFlat ? 12 : 8) + (item.level - topLevel) * 14 }}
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
                  <ChevronRight aria-hidden />
                </button>
              ) : !isFlat ? (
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
              <OpenNoteCount count={count} />
            </div>
          )
        }}
      </PanelList>
    </>
  )
}

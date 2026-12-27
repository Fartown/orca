import { useEffect, useMemo, useState } from 'react'
import type {
  MarkdownPreviewDocument,
  MarkdownPreviewRenderedBlock
} from '@/components/editor/markdown-preview/document-worker/markdown-preview-document-types'
import { keepBlockKeys, type KeyedBlock } from '../../../shared/markdown-embed-blocks/block-keys'
import type { PreviewNotes } from './preview-pages'

/** What was drawn last of a long document, and the keys its rows had then. */
type DrawnRows = { blocks: MarkdownPreviewRenderedBlock[]; rowKeys: readonly string[] }

const NONE: readonly string[] = []

/** Names every block by what is in it, so it is called the same whenever the document is opened. */
function namesOf({ blocks }: MarkdownPreviewDocument): string[] {
  const alike = new Map<string, number>()
  return blocks.map(({ contentSignature = '' }) => {
    const nth = (alike.get(contentSignature) ?? 0) + 1
    alike.set(contentSignature, nth)
    return `${contentSignature}#${nth}`
  })
}

type Rows = {
  document: MarkdownPreviewDocument
  blocks: KeyedBlock[]
  keys: readonly string[]
  made: number
  /** The keys of the rows that were in the window when the document changed. */
  held: readonly string[]
}

function rowsOf(
  document: MarkdownPreviewDocument & PreviewNotes,
  before: Rows | null,
  held: readonly string[]
): Rows {
  const live = new Map(
    document.live?.map((index, nth) => [index, document.liveSignatures?.[nth]] as const)
  )
  const blocks = document.blocks.map(({ contentSignature = '' }, index) => ({
    kind: document.kinds?.[index] ?? '',
    text: contentSignature,
    isLive: live.has(index),
    live: live.get(index)
  }))
  let made = before?.made ?? 0
  const keys = before
    ? keepBlockKeys(before.blocks, blocks, () => `+${(made += 1)}`)
    : blocks.map((_, index) => String(index))
  return {
    document,
    blocks: blocks.map((block, index) => ({ ...block, key: keys[index] })),
    keys,
    made,
    held
  }
}

/**
 * The rows of a long document that is edited while it is read. A row that is still there stays the
 * same one, with what it shows, until the new text of it has been drawn: a page in it goes on.
 */
export function useKeptRows(
  document: MarkdownPreviewDocument & PreviewNotes,
  drawn: DrawnRows | null
): {
  rowKeys: readonly string[]
  names: readonly string[]
  /** The rows to keep in the document until the window is back where the reader was. */
  held: readonly number[]
  /** What there is to show in each row. */
  available: ReadonlyMap<number, MarkdownPreviewRenderedBlock>
} {
  const [last, setLast] = useState(() => rowsOf(document, null, NONE))
  let rows = last
  if (last.document !== document) {
    rows = rowsOf(document, last, drawn?.blocks.map(({ index }) => drawn.rowKeys[index]) ?? NONE)
    setLast(rows)
  }
  const { keys, held } = rows
  useEffect(() => {
    if (held === NONE) {
      return
    }
    // The list hears of a scroll position that was put right in the frame after that.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        setLast((latest) => (latest.held === held ? { ...latest, held: NONE } : latest))
      )
    })
    return () => cancelAnimationFrame(frame)
  }, [held])
  const places = useMemo(() => new Map(keys.map((key, index) => [key, index])), [keys])
  return {
    rowKeys: keys,
    names: useMemo(() => namesOf(document), [document]),
    held: useMemo(() => held.flatMap((key) => places.get(key) ?? []), [held, places]),
    available: useMemo(
      () =>
        new Map(
          drawn?.blocks.flatMap((block) => {
            const index = places.get(drawn.rowKeys[block.index])
            return index === undefined ? [] : [[index, block] as const]
          })
        ),
      [drawn, places]
    )
  }
}

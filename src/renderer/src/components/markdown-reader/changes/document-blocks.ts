import { diffArrays } from 'diff'

export type SourceBlock = { text: string; startLine: number; endLine: number }

const FENCE = /^ {0,3}(`{3,}|~{3,}|:{3,})/
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/

/** The paragraphs, list items, tables and fences of a source, each with the lines that it is on. */
export function sourceBlocks(content: string): SourceBlock[] {
  const blocks: SourceBlock[] = []
  let current: { lines: string[]; startLine: number } | null = null
  let fence: string | null = null
  const end = (): void => {
    if (current) {
      const { lines, startLine } = current
      blocks.push({ text: lines.join('\n'), startLine, endLine: startLine + lines.length - 1 })
      current = null
    }
  }
  content.split(/\r?\n/).forEach((line, index) => {
    const marker = FENCE.exec(line)?.[1]
    if (fence !== null) {
      current?.lines.push(line)
      if (marker?.startsWith(fence) && line.trim() === marker) {
        fence = null
        end()
      }
      return
    }
    if (line.trim() === '') {
      end()
      return
    }
    const isWhole = HEADING.test(line)
    if (isWhole || marker || LIST_ITEM.test(line)) {
      end()
    }
    current ??= { lines: [], startLine: index + 1 }
    current.lines.push(line)
    if (marker) {
      fence = marker
    } else if (isWhole) {
      end()
    }
  })
  end()
  return blocks
}

function digest(text: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x85ebca6b) + index
  }
  return `${text.length}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

/** Digests say where a document changed, not what was there. */
export const digestBlocks = (blocks: readonly SourceBlock[]): SourceBlock[] =>
  blocks.map((block) => ({ ...block, text: digest(block.text) }))

/** Of a longer one only digests are kept. */
export const WHOLE_UP_TO = 600_000

export type DocumentChange = {
  /** The lines it is on now; for text that was only taken out, the line it was before. */
  startLine: number
  endLine: number
  before: string
  after: string
}

/** What is different in `now`, with neighbors as one. */
export function documentChanges(
  before: readonly string[],
  now: readonly SourceBlock[]
): DocumentChange[] {
  const changes: DocumentChange[] = []
  let at = 0
  let open: { removed: string[]; added: SourceBlock[] } | null = null
  const close = (): void => {
    if (!open) {
      return
    }
    const { removed, added } = open
    const line = added[0]?.startLine ?? now[at]?.startLine ?? now.at(-1)?.endLine ?? 1
    changes.push({
      startLine: line,
      endLine: added.at(-1)?.endLine ?? line,
      before: removed.join('\n\n'),
      after: added.map(({ text }) => text).join('\n\n')
    })
    open = null
  }
  for (const part of diffArrays(
    [...before],
    now.map(({ text }) => text)
  )) {
    if (part.removed) {
      open ??= { removed: [], added: [] }
      open.removed.push(...part.value)
    } else if (part.added) {
      open ??= { removed: [], added: [] }
      open.added.push(...now.slice(at, at + part.value.length))
      at += part.value.length
    } else {
      close()
      at += part.value.length
    }
  }
  close()
  return changes
}

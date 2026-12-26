import type { Nodes } from 'mdast'
import type { DiffComment } from '../file-review/diff-comment-types'
import {
  markdownNoteAnchor,
  type MarkdownNoteAnchor
} from '../markdown-review-anchor-recovery/markdown-note'
import {
  createMarkdownSourceVerifier,
  markdownSourceParser
} from '../self-hosted-artifacts/markdown-source-lines'
import { plainWords, plainWordsOf } from './plain-words'

export type SourceLines = { startLine: number; endLine: number }

/** Where a comment was left, as it was saved. */
export type NotePlace = SourceLines & {
  quote?: string
  anchor?: Omit<MarkdownNoteAnchor, 'original'>
}

export const placeOfNote = (note: DiffComment): NotePlace => ({
  startLine: note.startLine ?? note.lineNumber,
  endLine: note.lineNumber,
  quote: note.selectedText,
  anchor: markdownNoteAnchor(note)
})

/** `isFound` is false when the text no longer has what the comment is on: these are the lines it had. */
export type NoteLines = SourceLines & { isFound: boolean }

type Wordless = SourceLines & { names: string[] }

const spaceless = (text: string): string => text.replace(/\s+/g, '')
/** A quote of a source is cut at this length. */
const QUOTE_LENGTH = 2000
/** So many letters beside the words tell them from the same words elsewhere. */
const BESIDE = 4

/** The drawings, pages, formulas and pictures of a text, by what a comment on them quotes. */
function wordlessBlocks(source: string): Wordless[] {
  const rows = source.split('\n')
  const found: Wordless[] = []
  const add = ({ position }: Nodes, names: (string | null | undefined)[]): void => {
    if (position) {
      const [startLine, endLine] = [position.start.line, position.end.line]
      const written = rows.slice(startLine - 1, endLine).join('')
      found.push({
        startLine,
        endLine,
        names: [...names, written].flatMap((name) =>
          name?.trim() ? [spaceless(name.trim().slice(0, QUOTE_LENGTH))] : []
        )
      })
    }
  }
  const visit = (node: Nodes): void => {
    if (node.type === 'code' || node.type === 'math') {
      add(node, [node.value])
    } else if (node.type === 'paragraph') {
      const pictures = node.children.filter((child) => child.type === 'image')
      if (pictures.length > 0) {
        add(node, [
          pictures.map(({ alt }) => alt ?? '').join(' '),
          ...pictures.flatMap(({ alt, url }) => [alt, url])
        ])
      }
    } else if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  visit(markdownSourceParser.parse(source))
  return found
}

const once = <T>(read: () => T): (() => T) => {
  let known: { value: T } | undefined
  return () => (known ??= { value: read() }).value
}

/**
 * Says on which lines of `source` a comment is now. The lines it was saved with are those of a whole
 * block, a table or a long paragraph, and are wrong once something above them changes.
 */
export function noteLinesIn(
  source: string
): (note: NotePlace, drawn?: SourceLines | null) => NoteLines {
  const verify = once(() => createMarkdownSourceVerifier(source))
  const words = once(() => plainWords(source))
  const wordless = once(() => wordlessBlocks(source))

  /** Text the exact search does not read: inside HTML, or beside a formula. */
  const literally = (
    { quote = '', anchor, ...saved }: NotePlace,
    drawn?: SourceLines | null
  ): SourceLines | undefined => {
    const looked = plainWordsOf(quote)
    if (!looked) {
      return undefined
    }
    const { text, lineAt } = words()
    const before = plainWordsOf(anchor?.prefix ?? '').slice(-BESIDE)
    const after = plainWordsOf(anchor?.suffix ?? '').slice(0, BESIDE)
    const places: (SourceLines & { sides: number })[] = []
    for (let at = text.indexOf(looked); at !== -1; at = text.indexOf(looked, at + 1)) {
      const end = at + looked.length
      places.push({
        startLine: lineAt(at),
        endLine: lineAt(end - 1),
        sides:
          Number(text.startsWith(before, at - before.length)) + Number(text.startsWith(after, end))
      })
    }
    const within = ({ startLine, endLine }: SourceLines): typeof places =>
      places.filter((place) => place.startLine >= startLine && place.endLine <= endLine)
    if (drawn) {
      const [place, another] = within(drawn)
      return place && !another ? place : undefined
    }
    // Words that were there once and still are, are those words; others take what is around them.
    const [only, another] = places
    if (only && !another && !anchor?.repeated) {
      return only.sides > 0 || looked.length >= 8 ? only : undefined
    }
    const alike = places.filter(({ sides }) => sides === 2)
    const [match, second] = alike.length > 1 ? within(saved) : alike
    return match && !second ? match : undefined
  }

  const withoutWords = (
    { quote = '', anchor, ...saved }: NotePlace,
    drawn?: SourceLines | null
  ): SourceLines | undefined => {
    const name = spaceless(quote)
    // A long name of a picture is quoted by its start.
    const start = name.endsWith('...') ? name.slice(0, -3) : undefined
    const alike = name
      ? wordless().filter(({ names }) =>
          names.some((one) => one === name || (start && one.startsWith(start)))
        )
      : []
    const at = (lines: SourceLines): SourceLines | undefined =>
      alike.find(
        ({ startLine, endLine }) => startLine === lines.startLine && endLine === lines.endLine
      )
    if (drawn || alike.length < 2) {
      return drawn ? at(drawn) : alike[0]
    }
    const copies = anchor?.copies
    return copies?.of === alike.length ? alike[copies.nth] : at(saved)
  }

  const find = (note: NotePlace, drawn?: SourceLines | null): SourceLines | undefined => {
    const { quote, anchor } = note
    if (!anchor?.digest) {
      return withoutWords(note, drawn) ?? literally(note, drawn) ?? drawn ?? undefined
    }
    const { prefix, suffix, heading, length, digest, repeated = false, ...rest } = anchor
    const exact =
      quote && length
        ? verify()({
            quote,
            anchorContext: {
              prefix,
              suffix,
              heading,
              markdown: { ...rest, length, digest, repeated }
            }
          })
        : { reason: 'legacy' as const }
    if ('startLine' in exact) {
      return exact
    }
    return (drawn && literally(note, drawn)) ?? literally(note) ?? drawn ?? undefined
  }

  return (note, drawn) => {
    const { startLine, endLine } = find(note, drawn) ?? {}
    return startLine && endLine
      ? { startLine, endLine, isFound: true }
      : { startLine: note.startLine, endLine: note.endLine, isFound: false }
  }
}

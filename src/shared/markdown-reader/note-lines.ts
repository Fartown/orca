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
/** So many letters on both sides tell the words from the same words elsewhere, or so many on one. */
const ON_BOTH_SIDES = 4
const ON_ONE_SIDE = 12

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

/** How many letters in a row are the same, up to `length`. */
function alike(length: number, isSame: (index: number) => boolean): number {
  let count = 0
  while (count < length && isSame(count)) {
    count += 1
  }
  return count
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
    const { text, lineAt, headingAt } = words()
    const before = plainWordsOf(anchor?.prefix ?? '')
    const after = plainWordsOf(anchor?.suffix ?? '')
    const places: (SourceLines & { left: number; right: number })[] = []
    for (let at = text.indexOf(looked); at !== -1; at = text.indexOf(looked, at + 1)) {
      const end = at + looked.length
      places.push({
        startLine: lineAt(at),
        endLine: lineAt(end - 1),
        left: alike(before.length, (n) => before.at(-1 - n) === text[at - 1 - n]),
        right: alike(after.length, (n) => after[n] === text[end + n])
      })
    }
    const within = ({ startLine, endLine }: SourceLines): typeof places =>
      places.filter((place) => place.startLine >= startLine && place.endLine <= endLine)
    if (drawn) {
      const [place, another] = within(drawn)
      return place && !another ? place : undefined
    }
    const leftIsSame = ({ left }: { left: number }): boolean =>
      left >= Math.min(ON_BOTH_SIDES, before.length)
    const rightIsSame = ({ right }: { right: number }): boolean =>
      right >= Math.min(ON_BOTH_SIDES, after.length)
    // Words that were there once and still are, are those words.
    const [only, another] = places
    if (only && !another && !anchor?.repeated) {
      return leftIsSame(only) || rightIsSame(only) || looked.length >= 8 ? only : undefined
    }
    // Of several, it takes the section and what is around them.
    const heading = anchor?.heading && plainWordsOf(anchor.heading)
    const same = places
      .filter(
        (place) =>
          (!heading || headingAt(place.startLine) === heading) &&
          ((leftIsSame(place) && rightIsSame(place)) ||
            Math.max(place.left, place.right) >= ON_ONE_SIDE)
      )
      .toSorted((a, b) => b.left + b.right - a.left - a.right)
    const [best, next] = same
    if (best && next && best.left + best.right === next.left + next.right) {
      const [there, too] = within(saved).filter((place) => same.includes(place))
      return there && !too ? there : undefined
    }
    return best
  }

  const withoutWords = (
    { quote = '', anchor, ...saved }: NotePlace,
    drawn?: SourceLines | null
  ): SourceLines | undefined => {
    const name = spaceless(quote)
    // A long name of a picture is quoted by its start.
    const start = name.endsWith('...') ? name.slice(0, -3) : undefined
    const named = name
      ? wordless().filter(({ names }) =>
          names.some((one) => one === name || (start && one.startsWith(start)))
        )
      : []
    const at = (lines: SourceLines): SourceLines | undefined =>
      named.find(
        ({ startLine, endLine }) => startLine === lines.startLine && endLine === lines.endLine
      )
    if (drawn || named.length < 2) {
      return drawn ? at(drawn) : named[0]
    }
    const copies = anchor?.copies
    return copies?.of === named.length ? named[copies.nth] : at(saved)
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

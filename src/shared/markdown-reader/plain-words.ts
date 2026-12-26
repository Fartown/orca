const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' '
}

/** What starts a line of Markdown and is not among its words. */
const LINE_START =
  /^(?:[ \t]*>)*[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?(?:#{1,6}[ \t]+)?/

/** Below the names of a table, or across the page. */
const RULE = /^[ \t|:]*-[-| :\t]*$/

/** Keeps the lines apart, so that a tag over several of them moves none of the text. */
const withoutMarks = (text: string): string =>
  text
    .replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g, (tag) => tag.replace(/[^\n]/g, ''))
    .replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g, (entity) => ENTITIES[entity]!)
    .replace(/\]\([^)\n]*\)/g, '')

const lettersOf = (line: string): string => line.replace(/[\s*_`~|[\]\\\0]/g, '')

/** The words alone, without a space or a mark, so that a page and its source say the same. */
export const plainWordsOf = (text: string): string => lettersOf(withoutMarks(text))

type PlainWords = {
  text: string
  lineAt: (offset: number) => number
  /** The words of the heading that a line is under, or is. */
  headingAt: (line: number) => string
}

/** The words of a source, with the line and the heading that each is on. */
export function plainWords(source: string): PlainWords {
  const starts: number[] = []
  const headings: string[] = []
  let text = ''
  let fence: string | undefined
  for (const line of withoutMarks(source).split('\n')) {
    const words = RULE.test(line) ? '' : lettersOf(line.replace(LINE_START, ''))
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark) {
      fence = fence ? (mark.startsWith(fence) ? undefined : fence) : mark
    }
    headings.push(!fence && /^#{1,6}[ \t]/.test(line) ? words : (headings.at(-1) ?? ''))
    starts.push(text.length)
    text += words
  }
  return {
    text,
    headingAt: (line) => headings[line - 1] ?? '',
    lineAt: (offset) => {
      let low = 0
      let high = starts.length
      while (low < high) {
        const middle = (low + high) >>> 1
        if (starts[middle]! <= offset) {
          low = middle + 1
        } else {
          high = middle
        }
      }
      return low
    }
  }
}

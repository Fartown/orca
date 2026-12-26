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

/** Keeps the lines apart, so that a tag over several of them moves none of the text. */
const withoutMarks = (text: string): string =>
  text
    .replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g, (tag) => tag.replace(/[^\n]/g, ''))
    .replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g, (entity) => ENTITIES[entity]!)
    .replace(/\]\([^)\n]*\)/g, '')

const lettersOf = (line: string): string => line.replace(/[\s*_`~|[\]\\\0]/g, '')

/** The words alone, without a space or a mark, so that a page and its source say the same. */
export const plainWordsOf = (text: string): string => lettersOf(withoutMarks(text))

/** The words of a source, and which line each is on. */
export function plainWords(source: string): { text: string; lineAt: (offset: number) => number } {
  const starts: number[] = []
  let text = ''
  for (const line of withoutMarks(source).split('\n')) {
    starts.push(text.length)
    text += lettersOf(line.replace(LINE_START, ''))
  }
  return {
    text,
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

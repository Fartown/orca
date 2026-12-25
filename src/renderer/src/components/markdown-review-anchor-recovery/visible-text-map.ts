export type TextPoint = { node: Text; offset: number }

/**
 * A block's visible text with whitespace collapsed, and where each character sits in the DOM.
 * Separator spaces between cells, items and lines have no DOM point.
 */
export type VisibleTextMap = { text: string; points: (TextPoint | null)[] }

// Elements whose edges separate words even when the markup has no space between them.
const SEPARATED_TAGS = new Set([
  'BR',
  'TD',
  'TH',
  'TR',
  'LI',
  'P',
  'DIV',
  'PRE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'SUMMARY',
  'BLOCKQUOTE',
  'UL',
  'OL',
  'TABLE'
])

export function buildVisibleTextMap(
  block: HTMLElement,
  exclude: (child: Element) => boolean
): VisibleTextMap {
  let text = ''
  const points: (TextPoint | null)[] = []
  let pendingSpace = false
  const space = (): void => {
    pendingSpace = text.length > 0
  }
  const visit = (parent: Node): void => {
    for (const child of parent.childNodes) {
      if (child instanceof Text) {
        const value = child.data
        for (let index = 0; index < value.length; index += 1) {
          const char = value.charAt(index)
          if (/\s/.test(char)) {
            space()
            continue
          }
          if (pendingSpace) {
            text += ' '
            points.push(null)
            pendingSpace = false
          }
          text += char
          points.push({ node: child, offset: index })
        }
      } else if (
        child instanceof Element &&
        !child.matches('button,svg,.katex-mathml') &&
        !exclude(child)
      ) {
        const separated = SEPARATED_TAGS.has(child.tagName)
        if (separated) {
          space()
        }
        visit(child)
        if (separated) {
          space()
        }
      }
    }
  }
  visit(block)
  return { text, points }
}

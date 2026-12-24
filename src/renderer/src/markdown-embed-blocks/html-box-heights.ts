const KEPT = 200
const heights = new Map<string, number>()

/** How tall a page last was, so scrolling back to it does not move the document. */
export const readHtmlBoxHeight = (source: string): number | null => heights.get(source) ?? null

export function rememberHtmlBoxHeight(source: string, height: number): void {
  heights.delete(source)
  heights.set(source, height)
  const oldest = heights.size > KEPT ? heights.keys().next().value : undefined
  if (oldest !== undefined) {
    heights.delete(oldest)
  }
}

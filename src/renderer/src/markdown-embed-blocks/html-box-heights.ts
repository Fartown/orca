import { BoundedMap } from '../../../shared/collections/bounded-map'

const heights = new BoundedMap<string, number>({
  maxEntries: 200,
  maxBytes: 16 * 1024 * 1024,
  sizeOf: (_, source) => source.length * 2
})

/** How tall a page last was, so scrolling back to it does not move the document. */
export const readHtmlBoxHeight = (source: string): number | null => heights.peek(source) ?? null

export const rememberHtmlBoxHeight = (source: string, height: number): void => {
  heights.set(source, height)
}

import { BoundedMap } from '../collections/bounded-map'
import type { DiagramStore, DrawnDiagram } from './diagram-store'
import { readableDiagram } from './readable-diagram'
import { readSvgEmbedImage, type MarkdownDiagramEmbedImage } from './svg-embed-source'

const NOT_SVG: DrawnDiagram = { error: '', line: null }

const read = new BoundedMap<string, DrawnDiagram>({ maxEntries: 200 })
const readable = new BoundedMap<string, MarkdownDiagramEmbedImage>({ maxEntries: 200 })
const checking = new Set<string>()
const listeners = new Set<() => void>()

const keyOf = (source: string, dark: boolean): string => `${dark ? 'd' : 'l'}:${source}`

function readOnce(source: string): DrawnDiagram {
  const known = read.get(source)
  if (known) {
    return known
  }
  const image = readSvgEmbedImage(source) ?? NOT_SVG
  read.set(source, image)
  return image
}

/** Drawings written as SVG: shown at once, then on another page when this one hides their text. */
export const svgDiagrams: DiagramStore = {
  subscribe: (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  read: (source, dark) => readable.get(keyOf(source, dark)) ?? readOnce(source),
  draw: (source, dark) => {
    const key = keyOf(source, dark)
    const image = readOnce(source)
    if (!('markup' in image) || readable.has(key) || checking.has(key)) {
      return
    }
    checking.add(key)
    void readableDiagram(image, dark).then((shown) => {
      checking.delete(key)
      readable.set(key, shown)
      if (shown !== image) {
        listeners.forEach((listener) => listener())
      }
    })
  }
}

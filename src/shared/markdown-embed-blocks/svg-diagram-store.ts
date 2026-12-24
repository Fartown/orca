import { BoundedMap } from '../collections/bounded-map'
import type { DiagramStore, DrawnDiagram } from './diagram-store'
import { readableDiagram } from './readable-diagram'
import { readSvgEmbedImage } from './svg-embed-source'

const NOT_SVG: DrawnDiagram = { error: '', line: null }

const read = new BoundedMap<string, DrawnDiagram>({ maxEntries: 200 })
const readable = new BoundedMap<string, DrawnDiagram>({ maxEntries: 200 })
const checking = new Map<string, Promise<DrawnDiagram>>()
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
    const image = readOnce(source)
    if ('error' in image) {
      return Promise.resolve(image)
    }
    const key = keyOf(source, dark)
    const known = readable.get(key) ?? checking.get(key)
    if (known) {
      return Promise.resolve(known)
    }
    const check = readableDiagram(image, dark).then((shown) => {
      checking.delete(key)
      readable.set(key, shown)
      if (shown !== image) {
        listeners.forEach((listener) => listener())
      }
      return shown
    })
    checking.set(key, check)
    return check
  }
}

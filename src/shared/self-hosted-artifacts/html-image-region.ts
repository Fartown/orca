import type { HtmlAnchorEvidence } from './html-anchor'
import { fingerprintPayload } from './html-fingerprint'

export type Region = NonNullable<HtmlAnchorEvidence['element']>['region']
type Point = { x: number; y: number }

const entries = new WeakMap<Document, URL>()

export function initialDocumentUrl(doc: Document): URL {
  let entry = entries.get(doc)
  if (!entry) {
    const navigation = doc.defaultView?.performance.getEntriesByType('navigation')[0]
    entry = new URL(navigation?.name || doc.URL)
    entries.set(doc, entry)
  }
  return entry
}

function imageSource(el: HTMLImageElement, base: string | null | undefined) {
  const entry = initialDocumentUrl(el.ownerDocument)
  const from = base ? URL.parse(base, entry) : entry
  const src = el.getAttribute('src')
  const original = src && from ? URL.parse(src, from) : null
  // A relative src survives a change of preview host only if it still identifies the loaded file.
  if (
    src &&
    original?.href === el.currentSrc &&
    original.protocol === entry.protocol &&
    original.host === entry.host
  ) {
    return src
  }
  const directory = URL.parse('.', entry)?.href
  // Keep routed images portable without colliding with a raw src resolved against <base>.
  return directory && el.currentSrc.startsWith(directory)
    ? [el.currentSrc.slice(directory.length)]
    : el.currentSrc
}

function position(value: string, space: number): number {
  if (value.endsWith('%')) {
    return (Number.parseFloat(value) * space) / 100
  }
  return value.endsWith('px') ? Number.parseFloat(value) : Number.NaN
}

function imageLayout(el: Element) {
  const win = el.ownerDocument.defaultView!
  if (
    !(el instanceof win.HTMLImageElement) ||
    !el.complete ||
    !el.currentSrc ||
    !el.naturalWidth ||
    !el.naturalHeight
  ) {
    return null
  }
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = win.getComputedStyle(node)
    if (
      style.transform !== 'none' ||
      style.rotate !== 'none' ||
      style.scale !== 'none' ||
      style.clipPath !== 'none' ||
      Number(style.zoom) !== 1
    ) {
      return null
    }
  }
  const css = win.getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  const left = Number.parseFloat(css.paddingLeft) + Number.parseFloat(css.borderLeftWidth)
  const top = Number.parseFloat(css.paddingTop) + Number.parseFloat(css.borderTopWidth)
  const width =
    rect.width -
    left -
    Number.parseFloat(css.paddingRight) -
    Number.parseFloat(css.borderRightWidth)
  const height =
    rect.height -
    top -
    Number.parseFloat(css.paddingBottom) -
    Number.parseFloat(css.borderBottomWidth)
  if (!(width > 0 && height > 0)) {
    return null
  }
  const content = new win.DOMRect(rect.left + left, rect.top + top, width, height)
  const sx = width / el.naturalWidth
  const sy = height / el.naturalHeight
  let scale: number
  switch (css.objectFit) {
    case 'contain':
      scale = Math.min(sx, sy)
      break
    case 'cover':
      scale = Math.max(sx, sy)
      break
    case 'scale-down':
      scale = Math.min(1, sx, sy)
      break
    case 'none':
      scale = 1
      break
    case 'fill':
      scale = 0
      break
    default:
      return null
  }
  const w = scale ? el.naturalWidth * scale : width
  const h = scale ? el.naturalHeight * scale : height
  const offsets = css.objectPosition.split(/\s+/)
  if (offsets.length !== 2) {
    return null
  }
  const x = position(offsets[0]!, width - w)
  const y = position(offsets[1]!, height - h)
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null
  }
  const image = new win.DOMRect(content.left + x, content.top + y, w, h)
  // Legacy regions used the border box. It is interchangeable only for an unpadded fill.
  const legacy = !scale && width === rect.width && height === rect.height && !x && !y
  const base = el.ownerDocument.querySelector('base[href]')?.getAttribute('href')
  const layout = fingerprintPayload([
    imageSource(el, base),
    ...(base ? ['base', base] : []),
    el.naturalWidth,
    el.naturalHeight,
    css.objectFit,
    css.objectPosition,
    css.padding,
    css.borderWidth,
    ...(legacy ? [] : ['image']),
    ...(scale ? [] : [Math.round((rect.width / rect.height) * 1000)])
  ])
  return { image, content, layout }
}

function contains(outer: DOMRect, inner: DOMRect): boolean {
  const epsilon = 0.000001
  return (
    inner.left >= outer.left - epsilon &&
    inner.top >= outer.top - epsilon &&
    inner.right <= outer.right + epsilon &&
    inner.bottom <= outer.bottom + epsilon
  )
}

export function regionFor(el: Element, start: Point, end: Point): Region | null {
  const win = el.ownerDocument.defaultView!
  const width = Math.abs(start.x - end.x)
  const height = Math.abs(start.y - end.y)
  if (!(el instanceof win.HTMLImageElement) || width < 5 || height < 5) {
    return undefined
  }
  const area = imageLayout(el)
  const rect = new win.DOMRect(Math.min(start.x, end.x), Math.min(start.y, end.y), width, height)
  if (!area || !contains(area.image, rect) || !contains(area.content, rect)) {
    return null
  }
  const { image, layout } = area
  return {
    x: Math.max(0, (rect.left - image.left) / image.width),
    y: Math.max(0, (rect.top - image.top) / image.height),
    width: Math.min(1, width / image.width),
    height: Math.min(1, height / image.height),
    layout
  }
}

export function elementRect(el: Element, region?: Region): DOMRect | undefined {
  if (!region) {
    return el.getBoundingClientRect()
  }
  const area = imageLayout(el)
  if (!area || area.layout !== region.layout) {
    return undefined
  }
  const { image, content } = area
  const rect = new DOMRect(
    image.left + image.width * region.x,
    image.top + image.height * region.y,
    image.width * region.width,
    image.height * region.height
  )
  return contains(content, rect) ? rect : undefined
}

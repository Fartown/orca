import type { HtmlMark } from './html-comment-document'
import { elementRect, resolveHtmlElement, type HtmlElementIndex } from './html-element-anchor'
import { indexHtmlDocument, type HtmlLocation } from './html-document-index'
import type { HtmlQuoteAnchor } from './html-quote'

export type HtmlPlacement = {
  id: string
  state: HtmlLocation['state']
  top?: number
  height?: number
}

export function htmlLocations(doc: Document) {
  const index = indexHtmlDocument(doc)
  const elements: HtmlElementIndex = new Map()
  function resolve(anchor: HtmlQuoteAnchor): HtmlLocation {
    const html = anchor.anchorContext?.html
    return html?.element ? resolveHtmlElement(doc, html, elements) : index.resolve(anchor)
  }
  return { capture: index.capture, resolve }
}

function rectOf(mark: HtmlMark, location: HtmlLocation): DOMRect | undefined {
  const region = location.state === 'exact' ? mark.anchorContext?.html?.element?.region : undefined
  return (
    location.range?.getBoundingClientRect() ??
    (location.element && elementRect(location.element, region))
  )
}

function target(location: HtmlLocation): Element | undefined {
  return location.element ?? location.range?.startContainer.parentElement ?? undefined
}

export function htmlCommentRender(doc: Document) {
  const win = doc.defaultView!
  const items = new Map<string, { mark: HtmlMark; location: HtmlLocation }>()
  const sheet = new win.CSSStyleSheet()
  sheet.replaceSync(`
    ::highlight(orca-review) { text-decoration: underline dashed currentColor; }
    ::highlight(orca-review-active) { text-decoration: underline solid currentColor 2px; background-color: color-mix(in srgb, Highlight 20%, transparent); }
  `)
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
  const boxes = new Map<string, HTMLElement>()
  let active: string | null = null
  function highlight(id: string | null) {
    active = id
    const range = id && items.get(id)?.location.range
    if (range && win.Highlight) {
      win.CSS.highlights.set('orca-review-active', new win.Highlight(range))
    } else {
      win.CSS.highlights?.delete('orca-review-active')
    }
    for (const [key, el] of boxes) {
      el.style.outlineStyle = key === active ? 'solid' : 'dashed'
    }
  }

  function rebuild(marks: HtmlMark[], index?: ReturnType<typeof htmlLocations>): void {
    items.clear()
    for (const box of boxes.values()) {
      box.remove()
    }
    boxes.clear()
    const ranges: Range[] = []
    const overlays = doc.createDocumentFragment()
    for (const mark of marks) {
      const location = (index ??= htmlLocations(doc)).resolve(mark)
      items.set(mark.id, { mark, location })
      if (location.range) {
        ranges.push(location.range)
      } else if (location.element && location.state === 'exact') {
        const box = doc.createElement('div')
        box.style.cssText =
          'all:initial;pointer-events:none;position:fixed;z-index:2147483646;outline:2px dashed Highlight'
        overlays.append(box)
        boxes.set(mark.id, box)
      }
    }
    doc.documentElement.append(overlays)
    if (win.Highlight) {
      win.CSS.highlights.set('orca-review', new win.Highlight(...ranges))
    }
    highlight(active)
  }

  function measure(): HtmlPlacement[] {
    const placements: HtmlPlacement[] = []
    const updates: [HTMLElement, DOMRect | undefined][] = []
    for (const [id, { mark, location }] of items) {
      const rect = rectOf(mark, location)
      const placement: HtmlPlacement = { id, state: location.state }
      const box = boxes.get(id)
      if (box && !rect) {
        placement.state = 'changed'
      }
      if (rect?.height && rect.width) {
        placement.top = rect.top
        placement.height = rect.height
      }
      if (box) {
        updates.push([box, rect])
      }
      placements.push(placement)
    }
    for (const [box, rect] of updates) {
      if (rect?.height && rect.width) {
        Object.assign(box.style, {
          display: 'block',
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`
        })
      } else {
        box.style.display = 'none'
      }
    }
    return placements
  }

  function hit(event: MouseEvent): string | undefined {
    const hits: string[] = []
    for (const [id, { location }] of items) {
      if (
        location.range &&
        [...location.range.getClientRects()].some(
          (r) =>
            r.left <= event.clientX &&
            event.clientX <= r.right &&
            r.top <= event.clientY &&
            event.clientY <= r.bottom
        )
      ) {
        hits.push(id)
      }
    }
    return hits[(hits.indexOf(active ?? '') + 1) % hits.length]
  }

  function reveal(id: string, done: (visible: boolean) => void): void {
    const item = items.get(id)
    if (!item) {
      done(false)
      return
    }
    const { mark, location } = item
    const el = target(location)
    if (!el) {
      done(false)
      return
    }
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const rect = rectOf(mark, location)
    if (rect && (rect.top < 0 || rect.top > win.innerHeight)) {
      win.scrollBy({ top: rect.top - win.innerHeight / 2, behavior: 'instant' })
    }
    win.requestAnimationFrame(() => {
      const current = items.get(id)
      const area = current && rectOf(current.mark, current.location)
      if (!area || !area.width || !area.height || !el.isConnected || id !== active) {
        done(false)
        return
      }
      let top = 0,
        bottom = win.innerHeight,
        left = 0,
        right = win.innerWidth
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const css = win.getComputedStyle(parent)
        if (css.overflow !== 'visible') {
          const bounds = parent.getBoundingClientRect()
          if (css.overflowY !== 'visible') {
            top = Math.max(top, bounds.top)
            bottom = Math.min(bottom, bounds.bottom)
          }
          if (css.overflowX !== 'visible') {
            left = Math.max(left, bounds.left)
            right = Math.min(right, bounds.right)
          }
        }
      }
      done(
        Math.max(left, area.left) < Math.min(right, area.right) &&
          Math.max(top, area.top) < Math.min(bottom, area.bottom)
      )
    })
  }
  function detach(): void {
    items.clear()
    for (const el of boxes.values()) {
      el.remove()
    }
    win.CSS.highlights?.delete('orca-review')
    win.CSS.highlights?.delete('orca-review-active')
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet)
  }
  return { rebuild, measure, reveal, highlight, hit, detach }
}

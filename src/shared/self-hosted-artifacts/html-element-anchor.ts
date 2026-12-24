import { fingerprintPayload } from './html-fingerprint'
import type { HtmlAnchorEvidence } from './html-anchor'
import type { HtmlLocation } from './html-document-index'
import { domPoint, isHiddenElement, nodeAtPoint, PRIVATE_HTML } from './html-dom-point'
import { normalizeHtmlQuote, type HtmlQuoteAnchor } from './html-quote'

type Region = NonNullable<HtmlAnchorEvidence['element']>['region']
type Point = { x: number; y: number }

function imageLayout(el: Element): string | null {
  const win = el.ownerDocument.defaultView!
  if (!(el instanceof win.HTMLImageElement) || !el.complete || !el.naturalWidth) {
    return null
  }
  const css = win.getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  if (!rect.width || !rect.height || css.transform !== 'none') {
    return null
  }
  return fingerprintPayload([
    el.currentSrc === el.src ? el.getAttribute('src') : el.currentSrc,
    el.naturalWidth,
    el.naturalHeight,
    css.objectFit,
    css.objectPosition,
    css.padding,
    css.borderWidth,
    Math.round((rect.width / rect.height) * 1000)
  ])
}

function regionFor(el: Element, start: Point, end: Point): Region {
  const layout = imageLayout(el)
  if (!layout || Math.abs(start.x - end.x) < 5 || Math.abs(start.y - end.y) < 5) {
    return undefined
  }
  const rect = el.getBoundingClientRect()
  const x = Math.min(start.x, end.x) - rect.left
  const y = Math.min(start.y, end.y) - rect.top
  const width = Math.abs(start.x - end.x)
  const height = Math.abs(start.y - end.y)
  return x < 0 || y < 0 || x + width > rect.width || y + height > rect.height
    ? undefined
    : {
        x: x / rect.width,
        y: y / rect.height,
        width: width / rect.width,
        height: height / rect.height,
        layout
      }
}

export function elementRect(el: Element, region?: Region): DOMRect {
  const r = el.getBoundingClientRect()
  return region
    ? new DOMRect(
        r.x + r.width * region.x,
        r.y + r.height * region.y,
        r.width * region.width,
        r.height * region.height
      )
    : r
}

function identity(el: Element) {
  if (el.closest(PRIVATE_HTML) || el.querySelector(PRIVATE_HTML)) {
    return null
  }
  const tag = el.localName
  const label = normalizeHtmlQuote(
    el.getAttribute('aria-label') ||
      el.getAttribute('alt') ||
      (el instanceof el.ownerDocument.defaultView!.HTMLElement ? el.innerText : '')
  )
  const digest = fingerprintPayload([
    tag,
    label,
    el.getAttribute('src'),
    el.getAttribute('href'),
    el.getAttribute('role'),
    el.querySelector('img')?.getAttribute('src')
  ])
  return {
    digest,
    quote: normalizeHtmlQuote(`<${tag}> ${label.slice(0, 160).replace(/[\uD800-\uDBFF]$/, '')}`)
  }
}

export function resolveHtmlElement(doc: Document, html: HtmlAnchorEvidence): HtmlLocation {
  if (!/^[a-zA-Z][\w-]*$/.test(html.start.tag)) {
    return { state: 'missing' }
  }
  const original = nodeAtPoint(doc, html.start)
  const nodes = doc.body.getElementsByTagName(html.start.tag)
  let found: Element | undefined
  let nearby: Element | undefined
  if (nodes.length > 4096) {
    return { state: 'ambiguous' }
  }
  for (const el of nodes) {
    if (el.closest(PRIVATE_HTML) || domPoint(el, 0).key !== html.start.key) {
      continue
    }
    if (el === original && (isHiddenElement(el) || !el.getClientRects().length)) {
      return { state: 'hidden' }
    }
    if (identity(el)?.digest !== html.digest) {
      if (el === original && html.start.key) {
        nearby = el
      }
      continue
    }
    if (found) {
      return { state: 'ambiguous' }
    }
    found = el
  }
  if (!found) {
    return nearby ? { state: 'changed', element: nearby } : { state: 'missing' }
  }
  if (!html.start.key && found !== original) {
    return { state: 'ambiguous' }
  }
  if (!found.getClientRects().length || isHiddenElement(found)) {
    return { state: 'hidden' }
  }
  const region = html.element?.region
  if (region && region.layout !== imageLayout(found)) {
    return { state: 'changed', element: found }
  }
  return { state: 'exact', element: found }
}

function captureElement(el: Element, region: Region): HtmlQuoteAnchor | null {
  const info = identity(el)
  const point = domPoint(el, 0)
  if (!info || point.path.length > 128 || point.tag.length > 128) {
    return null
  }
  const html: HtmlAnchorEvidence = {
    version: 2,
    start: point,
    end: point,
    length: info.quote.length,
    digest: info.digest,
    repeated: false,
    element: region ? { region } : {}
  }
  if (resolveHtmlElement(el.ownerDocument, html).state !== 'exact') {
    return null
  }
  return { quote: info.quote, anchorContext: { offset: 0, html } }
}

export function installHtmlPicker(
  doc: Document,
  finish: (anchor: HtmlQuoteAnchor | null, el?: Element) => void
) {
  const win = doc.defaultView!
  const preview = doc.createElement('div')
  preview.style.cssText =
    'all:initial;position:fixed;pointer-events:none;z-index:2147483647;outline:2px solid Highlight;background:color-mix(in srgb, Highlight 15%, transparent)'
  doc.documentElement.append(preview)
  let active: Element | null = null
  let leaf: Element | null = null
  let start: Point | undefined
  let region: Region
  const abort = new win.AbortController()
  const options = { capture: true, signal: abort.signal, passive: false }
  function target(e: Event): Element | null {
    if (
      !(e.target instanceof win.Element) ||
      !doc.body.contains(e.target) ||
      e.target.closest(PRIVATE_HTML)
    ) {
      return null
    }
    const el =
      e.target.closest('button,a,[role=button]') ??
      e.target.closest('img,svg,canvas,td,th') ??
      e.target
    return el === doc.body ? null : el
  }
  function display(el: Element | null): void {
    active = el
    preview.style.display = el ? 'block' : 'none'
    if (el) {
      const r = elementRect(el, region)
      Object.assign(preview.style, {
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`
      })
    }
  }
  function stop(e: Event): void {
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  function close(): void {
    abort.abort()
    preview.remove()
  }
  function select(): void {
    const anchor = active && captureElement(active, region)
    close()
    finish(anchor, active ?? undefined)
  }
  win.addEventListener(
    'pointermove',
    (e) => {
      stop(e)
      if (start && active) {
        region = regionFor(active, start, e)
        display(active)
      } else {
        leaf = target(e)
        display(leaf)
      }
    },
    options
  )
  win.addEventListener(
    'pointerdown',
    (e) => {
      stop(e)
      region = undefined
      leaf = target(e)
      display(leaf)
      start = { x: e.clientX, y: e.clientY }
    },
    options
  )
  win.addEventListener(
    'pointerup',
    (e) => {
      stop(e)
      if (start && active) {
        region = regionFor(active, start, e)
      }
      start = undefined
    },
    options
  )
  win.addEventListener(
    'pointercancel',
    () => {
      start = undefined
      region = undefined
      display(null)
    },
    options
  )
  win.addEventListener(
    'click',
    (e) => {
      stop(e)
      if (!active) {
        display(target(e))
      }
      select()
    },
    options
  )
  for (const name of ['mousedown', 'mouseup', 'auxclick', 'dragstart', 'contextmenu', 'submit']) {
    win.addEventListener(name, stop, options)
  }
  win.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        stop(e)
        close()
        finish(null)
      } else if (e.key === 'Enter' || e.key === ' ') {
        stop(e)
        select()
      } else if (
        e.key === 'ArrowUp' &&
        active?.parentElement &&
        active.parentElement !== doc.body
      ) {
        stop(e)
        region = undefined
        display(active.parentElement)
      } else if (e.key === 'ArrowDown' && leaf) {
        stop(e)
        display(leaf)
      }
    },
    options
  )
  return close
}

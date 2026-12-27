import { elementRect, regionFor, type Region } from './html-image-region'
import { createPickerInput } from './html-picker-input'
import { fingerprintPayload } from './html-fingerprint'
import type { HtmlAnchorEvidence } from './html-anchor'
import type { HtmlLocation } from './html-document-index'
import { domPoint, isHiddenElement, nodeAtPoint, PRIVATE_HTML } from './html-dom-point'
import { normalizeHtmlQuote, type HtmlQuoteAnchor } from './html-quote'

export { elementRect }

type Point = { x: number; y: number }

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

export type HtmlElementIndex = Map<string, Map<string | undefined, Element[]>>

export function resolveHtmlElement(
  doc: Document,
  html: HtmlAnchorEvidence,
  index: HtmlElementIndex = new Map()
): HtmlLocation {
  if (!/^[a-zA-Z][\w-]*$/.test(html.start.tag)) {
    return { state: 'missing' }
  }
  const original = nodeAtPoint(doc, html.start)
  let found: Element | undefined
  let nearby: Element | undefined
  let groups = index.get(html.start.tag)
  if (!groups) {
    const nodes = doc.body.getElementsByTagName(html.start.tag)
    if (nodes.length > 4096) {
      return { state: 'ambiguous' }
    }
    groups = new Map<string | undefined, Element[]>()
    for (const el of nodes) {
      if (el.closest(PRIVATE_HTML)) {
        continue
      }
      const key = domPoint(el, 0).key
      const group = groups.get(key) ?? []
      group.push(el)
      groups.set(key, group)
    }
    index.set(html.start.tag, groups)
  }
  for (const el of groups.get(html.start.key) ?? []) {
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
  if (region && !elementRect(found, region)) {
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
  const abort = new win.AbortController()
  const input = createPickerInput(doc, abort.signal, () => {
    close()
    finish(null)
  })
  if (!input) {
    return undefined
  }
  const preview = input.body.ownerDocument.createElement('div')
  preview.style.cssText =
    'all:initial;position:fixed;pointer-events:none;z-index:2147483647;outline:2px solid Highlight;background:color-mix(in srgb, Highlight 15%, transparent)'
  input.body.append(preview)
  let active: Element | null = null
  let leaf: Element | null = null
  let start: Point | undefined
  let region: Region | null
  let confirm: string | undefined
  const options = { capture: true, signal: abort.signal, passive: false }
  function target(node: EventTarget | null): Element | null {
    if (!(node instanceof win.Element) || !doc.body.contains(node) || node.closest(PRIVATE_HTML)) {
      return null
    }
    const el =
      node.closest('button,a,[role=button]') ?? node.closest('img,svg,canvas,td,th') ?? node
    return el === doc.body ? null : el
  }
  function display(el: Element | null): void {
    active = el
    const r = el && region !== null && elementRect(el, region)
    preview.style.display = r ? 'block' : 'none'
    if (r) {
      Object.assign(preview.style, {
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`
      })
    }
  }
  function candidate(node: EventTarget | null): void {
    region = undefined
    leaf = target(node)
    display(leaf)
  }
  function stop(e: Event): void {
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  const close = (): void => {
    abort.abort()
    input.close()
  }
  function select(): void {
    if (!active || region === null) {
      return
    }
    const anchor = captureElement(active, region)
    close()
    finish(anchor, active)
  }
  display(null)
  win.addEventListener('scroll', () => display(active), options)
  input.win.addEventListener(
    'pointermove',
    (e) => {
      stop(e)
      if (start && active) {
        region = regionFor(active, start, e)
        display(active)
      } else {
        candidate(input.hit(e))
      }
    },
    options
  )
  input.win.addEventListener(
    'pointerdown',
    (e) => {
      stop(e)
      candidate(input.hit(e))
      start = { x: e.clientX, y: e.clientY }
    },
    options
  )
  input.win.addEventListener(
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
  input.win.addEventListener(
    'pointercancel',
    (e) => {
      stop(e)
      start = undefined
      candidate(null)
    },
    options
  )
  input.win.addEventListener(
    'click',
    (e) => {
      stop(e)
      if (!active) {
        candidate(input.hit(e))
      }
      select()
    },
    options
  )
  input.win.addEventListener('contextmenu', stop, options)
  input.win.addEventListener(
    'keydown',
    (e) => {
      e.stopImmediatePropagation()
      if (e.key === 'Tab') {
        e.preventDefault()
        candidate(input.next(leaf, e.shiftKey, target))
        return
      }
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        return
      }
      e.preventDefault()
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        confirm = e.key
      } else if (
        e.key === 'ArrowUp' &&
        active?.parentElement &&
        active.parentElement !== doc.body
      ) {
        region = undefined
        display(active.parentElement)
      } else if (e.key === 'ArrowDown' && leaf) {
        display(leaf)
      }
    },
    options
  )
  input.win.addEventListener(
    'keyup',
    (e) => {
      stop(e)
      if (e.key !== confirm) {
        return
      }
      confirm = undefined
      if (e.key === 'Escape') {
        close()
        finish(null)
      } else {
        select()
      }
    },
    options
  )
  return close
}

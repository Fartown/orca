import type { HtmlQuoteAnchor } from './html-quote'
import { htmlCommentRender, htmlLocations, type HtmlPlacement } from './html-comment-render'
import { installHtmlPicker } from './html-element-anchor'
import { initialDocumentUrl } from './html-image-region'
import { PRIVATE_HTML } from './html-dom-point'

export const HTML_COMMENT_CHANNEL = 'orca:html-review'
export type HtmlMark = HtmlQuoteAnchor & { id: string; captureId?: string }
export type HtmlSelection = HtmlQuoteAnchor & {
  captureId?: string
  left: number
  top: number
  wholeBlock: boolean
  width: number
  height: number
}
export type HtmlReviewEvent =
  | { type: 'target'; selection: HtmlSelection | null }
  | { type: 'reveal'; id: string }
  | { type: 'revealed'; id: string; visible: boolean }
  | { type: 'verified'; requestId: string; valid: boolean }
  | { type: 'picking'; enabled: boolean }
  | { type: 'missing'; ids: string[]; placements: HtmlPlacement[]; viewportHeight: number }

export type HtmlReviewCommand =
  | { type: 'marks'; marks: HtmlMark[] }
  | { type: 'active'; id: string | null; reveal?: boolean }
  | { type: 'verify'; requestId: string; anchor: HtmlQuoteAnchor & { captureId?: string } }
  | { type: 'pick'; enabled: boolean }
  | { type: 'clear' }
  | { type: 'detach' }

const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,figcaption,summary,th,td,dt,dd'
const INTERACTIVE = `button,${PRIVATE_HTML}`

export function attachHtmlCommentDocument(doc: Document, emit: (event: HtmlReviewEvent) => void) {
  const win = doc.defaultView ?? window
  initialDocumentUrl(doc)
  const render = htmlCommentRender(doc)
  const captures = new Map<string, [Node, Node]>()
  let index: ReturnType<typeof htmlLocations> | undefined
  let marks: HtmlMark[] = []
  let frame = 0
  let hovered: Element | null = null
  let target: HtmlSelection | null = null
  let stopPicker: (() => void) | undefined
  let detached = false
  const key = win.crypto.getRandomValues(new Uint32Array(2)).join('-')
  let counter = 0

  function remember(anchor: HtmlQuoteAnchor, element?: Element): string | undefined {
    const location = element ? undefined : (index ??= htmlLocations(doc)).resolve(anchor)
    const first = element ?? location?.range?.startContainer
    const last = element ?? location?.range?.endContainer
    if (!first || !last) {
      return undefined
    }
    const id = `${key}-${counter++}`
    captures.set(id, [first, last])
    if (captures.size > 32) {
      const draft = marks.find((m) => m.id === 'draft')?.captureId
      for (const stale of captures.keys()) {
        if (stale !== draft) {
          captures.delete(stale)
          break
        }
      }
    }
    return id
  }

  function measure(): void {
    const placements = render.measure()
    const ids = placements.filter((p) => p.state !== 'exact').map((p) => p.id)
    emit({ type: 'missing', ids, placements, viewportHeight: win.innerHeight })
  }
  function rebuild(): void {
    if (marks.length) {
      index ??= htmlLocations(doc)
    }
    render.rebuild(marks, index)
    measure()
  }

  function selection(): HtmlSelection | null {
    const current = doc.getSelection()
    const wholeBlock = !current?.rangeCount || current.isCollapsed
    if (stopPicker || (wholeBlock && !hovered?.isConnected)) {
      return null
    }
    const range = wholeBlock ? doc.createRange() : current.getRangeAt(0)
    if (wholeBlock && hovered) {
      range.selectNodeContents(hovered)
    }
    if (
      range.startContainer.parentElement?.closest(INTERACTIVE) ||
      !doc.body.contains(range.commonAncestorContainer)
    ) {
      return null
    }
    const rect =
      wholeBlock && hovered ? hovered.getBoundingClientRect() : [...range.getClientRects()].at(-1)
    if (!rect || rect.bottom < 0 || rect.top > win.innerHeight || (wholeBlock && rect.left < 30)) {
      return null
    }
    const anchor = (index ??= htmlLocations(doc)).capture(range)
    const captureId = anchor && remember(anchor)
    return anchor && captureId
      ? {
          ...anchor,
          captureId,
          wholeBlock,
          left: wholeBlock ? rect.left - 29 : rect.right - 38,
          top: wholeBlock ? rect.top : rect.bottom + 5,
          width: win.innerWidth,
          height: win.innerHeight
        }
      : null
  }

  function schedule(): void {
    if (frame || detached) {
      return
    }
    frame = win.requestAnimationFrame(() => {
      frame = 0
      if (marks.length) {
        if (!index) {
          rebuild()
        } else {
          measure()
        }
      }
      const next = selection()
      if (next || target) {
        emit({ type: 'target', selection: next })
      }
      target = next
    })
  }
  function onMove(event: MouseEvent): void {
    const element = event.target
    if (stopPicker || !(element instanceof win.Element)) {
      return
    }
    const block = element.closest(INTERACTIVE) ? null : element.closest(BLOCK)
    if (block === hovered) {
      return
    }
    if (
      !block &&
      target?.wholeBlock &&
      Math.abs(event.clientX - target.left - 12) < 22 &&
      Math.abs(event.clientY - target.top - 12) < 20
    ) {
      return
    }
    hovered = block
    schedule()
  }
  function onClick(event: MouseEvent): void {
    if (
      !(event.target instanceof win.Element) ||
      !doc.getSelection()?.isCollapsed ||
      event.target.closest(`a,${INTERACTIVE}`)
    ) {
      return
    }
    const id = render.hit(event)
    if (id) {
      emit({ type: 'reveal', id })
    }
  }
  function refresh(): void {
    index = undefined
    if (marks.length || target || hovered) {
      schedule()
    }
  }
  const observer = new win.MutationObserver(refresh)
  const mutations = { subtree: true, childList: true, characterData: true, attributes: true }
  observer.observe(doc.body, mutations)
  if (doc.head) {
    observer.observe(doc.head, mutations)
  }
  observer.observe(doc.documentElement, { attributes: true })
  const resize = new win.ResizeObserver(refresh)
  resize.observe(doc.body)
  const controller = new win.AbortController()
  const options = { signal: controller.signal }
  doc.addEventListener('selectionchange', schedule, options)
  doc.addEventListener('scroll', schedule, { ...options, capture: true })
  doc.addEventListener('load', refresh, { ...options, capture: true })
  doc.addEventListener('error', refresh, { ...options, capture: true })
  doc.addEventListener('transitionend', refresh, options)
  doc.addEventListener('mousemove', onMove, options)
  doc.addEventListener('click', onClick, options)
  win.addEventListener('resize', refresh, options)
  return (command: HtmlReviewCommand): void => {
    switch (command.type) {
      case 'marks':
        marks = command.marks
        rebuild()
        break
      case 'verify': {
        const { anchor, requestId } = command
        const original = anchor.captureId && captures.get(anchor.captureId)
        const current = htmlLocations(doc).resolve(anchor)
        const valid =
          !!original &&
          current.state === 'exact' &&
          original[0] === (current.element ?? current.range?.startContainer) &&
          original[1] === (current.element ?? current.range?.endContainer)
        emit({ type: 'verified', requestId, valid })
        break
      }
      case 'pick': {
        stopPicker?.()
        hovered = null
        stopPicker = command.enabled
          ? installHtmlPicker(doc, (anchor, el) => {
              stopPicker = undefined
              emit({ type: 'picking', enabled: false })
              if (anchor && el) {
                const rect = el.getBoundingClientRect()
                emit({
                  type: 'target',
                  selection: {
                    ...anchor,
                    captureId: remember(anchor, el),
                    wholeBlock: true,
                    left: rect.left,
                    top: rect.top,
                    width: win.innerWidth,
                    height: win.innerHeight
                  }
                })
              }
            })
          : undefined
        emit({ type: 'picking', enabled: !!stopPicker })
        break
      }
      case 'active': {
        const id = command.id
        render.highlight(id)
        if (command.reveal && id) {
          render.reveal(id, (visible) => {
            if (!detached) {
              emit({ type: 'revealed', id, visible })
            }
          })
        }
        break
      }
      case 'clear':
        hovered = null
        doc.getSelection()?.removeAllRanges()
        schedule()
        break
      case 'detach':
        detached = true
        stopPicker?.()
        controller.abort()
        observer.disconnect()
        resize.disconnect()
        win.cancelAnimationFrame(frame)
        render.detach()
    }
  }
}

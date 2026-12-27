import {
  parseHtmlBoxPage,
  readHtmlBoxTraits,
  type HtmlBoxTraits
} from '../../../../src/shared/markdown-embed-blocks/html-box-page'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import type { PageFile } from './page-file-reads'

/** A page to run; `isAnswer` when a site answered a form with it. */
export type PageToRun = { page: Document; traits: HtmlBoxTraits; isAnswer: boolean }

export function pageToRun(page: Document, isAnswer = false): PageToRun {
  return { page, traits: readHtmlBoxTraits(page), isAnswer }
}

function decodeText(body: Uint8Array, type: string): string {
  const start = new TextDecoder('latin1').decode(body.subarray(0, 2048))
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(type) ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start)
  try {
    return new TextDecoder(charset?.[1] ?? 'utf-8').decode(body)
  } catch {
    return new TextDecoder().decode(body)
  }
}

/** What a browser would show in place of a page whose form a site answered; null when it would stay. */
export function answerToRun({ url, type, body }: PageFile): PageToRun | null {
  if (body.length === 0) {
    return null
  }
  const kind = type.split(';')[0].trim().toLowerCase()
  if (kind === '' || kind.includes('html')) {
    const page = parseHtmlBoxPage(decodeText(body, type))
    const base = page.querySelector('base[href]') ?? page.createElement('base')
    // Addresses in it start from where it came from.
    base.setAttribute('href', new URL(base.getAttribute('href') ?? '', url).href)
    page.head.prepend(base)
    return pageToRun(page, true)
  }
  const page = parseHtmlBoxPage('')
  page.title = new URL(url).host
  const shown = page.createElement(kind.startsWith('image/') ? 'img' : 'pre')
  shown.style.cssText = 'margin:0;max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere'
  if (shown instanceof HTMLImageElement) {
    shown.src = `data:${kind};base64,${encodeBase64Bytes(body)}`
  } else {
    shown.textContent = decodeText(body, type)
  }
  page.body.append(shown)
  return pageToRun(page, true)
}

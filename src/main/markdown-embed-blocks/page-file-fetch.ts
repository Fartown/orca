import {
  fetchLinkPreviewResource,
  type LinkPreviewResource
} from '../link-preview/link-preview-page-fetch'
import type { PageWrite } from './page-write'

const TIMEOUT_MS = 25_000
/** A site may think long about what it was sent. */
const WRITE_TIMEOUT_MS = 120_000
const FILE_MAX_BYTES = 24 * 1024 * 1024
const ANY_TYPE: ReadonlySet<string> = new Set()
/** What belongs to the connection, or would say who is reading and where. */
const KEPT_BACK =
  /^(?:host|connection|content-length|cookie|origin|referer|expect|keep-alive|te|trailer|transfer-encoding|upgrade|accept-encoding|proxy-.*|sec-.*)$/i

/** Asks a public site the way a browser without cookies would; null when nothing answers. */
async function askSite(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  write?: PageWrite
): Promise<LinkPreviewResource | null> {
  const sent = Object.entries(headers).filter(([name]) => !KEPT_BACK.test(name))
  try {
    return await fetchLinkPreviewResource(url, {
      kind: 'image',
      mimeTypes: ANY_TYPE,
      anyAnswer: true,
      maxBytes: FILE_MAX_BYTES,
      headers: Object.fromEntries(sent),
      signal,
      write
    })
  } catch {
    // A header with characters HTTP has no room for, or a write that may not be tried again.
    return null
  }
}

export function fetchPageFile(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal | undefined
): Promise<LinkPreviewResource | null> {
  const deadline = AbortSignal.timeout(TIMEOUT_MS)
  return askSite(url, headers, signal ? AbortSignal.any([signal, deadline]) : deadline)
}

/** Sends what may change something at a site. The phone going away does not stop it halfway. */
export function sendPageRequest(
  { url, headers = {}, method }: { url: string; headers?: Record<string, string>; method: string },
  body: Buffer
): Promise<LinkPreviewResource | null> {
  return askSite(url, headers, AbortSignal.timeout(WRITE_TIMEOUT_MS), { method, body })
}

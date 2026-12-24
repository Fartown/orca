import {
  fetchLinkPreviewResource,
  type LinkPreviewResource
} from '../link-preview/link-preview-page-fetch'
import type { PageWrite } from './page-write'

/** A site may think long about what it was sent. */
const WRITE_TIMEOUT_MS = 120_000
const FILE_MAX_BYTES = 24 * 1024 * 1024
const ANY_TYPE: ReadonlySet<string> = new Set()
/** What belongs to the connection, or would say who is reading and where. */
const KEPT_BACK =
  /^(?:host|connection|content-length|cookie|origin|referer|expect|keep-alive|te|trailer|transfer-encoding|upgrade|accept-encoding|proxy-.*|sec-.*)$/i

type Asked = { url: string; headers?: Record<string, string>; method?: string }

/** Asks a public site the way a browser without cookies would; null when nothing answers. */
async function askSite(
  { url, headers = {} }: Asked,
  signal: AbortSignal,
  write?: PageWrite
): Promise<LinkPreviewResource | null> {
  const sent = Object.entries(headers).filter(([name]) => !KEPT_BACK.test(name))
  try {
    return await fetchLinkPreviewResource(url, {
      kind: 'image',
      mimeTypes: ANY_TYPE,
      anyAnswer: true,
      // HEAD says how long a file is and brings none of it.
      maxBytes: write && !write.body ? Infinity : FILE_MAX_BYTES,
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
  file: Asked,
  signal: AbortSignal
): Promise<LinkPreviewResource | null> {
  return askSite(file, signal, file.method === 'HEAD' ? { method: file.method } : undefined)
}

/** Sends what may change something at a site. The phone going away does not stop it halfway. */
export function sendPageRequest(
  request: Asked & { method: string },
  body: Buffer
): Promise<LinkPreviewResource | null> {
  const { method } = request
  return askSite(request, AbortSignal.timeout(WRITE_TIMEOUT_MS), { method, body })
}

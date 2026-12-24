import {
  fetchLinkPreviewResource,
  type LinkPreviewResource
} from '../link-preview/link-preview-page-fetch'

const TIMEOUT_MS = 25_000
const FILE_MAX_BYTES = 24 * 1024 * 1024
const ANY_TYPE: ReadonlySet<string> = new Set()
/** What belongs to the connection, or would say who is reading and where. */
const KEPT_BACK =
  /^(?:host|connection|content-length|cookie|origin|referer|expect|keep-alive|te|trailer|transfer-encoding|upgrade|accept-encoding|proxy-.*|sec-.*)$/i

/** Gets a public file the way a browser without cookies would; null when nothing answers. */
export async function fetchPageFile(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal | undefined
): Promise<LinkPreviewResource | null> {
  const deadline = AbortSignal.timeout(TIMEOUT_MS)
  const sent = Object.entries(headers).filter(([name]) => !KEPT_BACK.test(name))
  try {
    return await fetchLinkPreviewResource(url, {
      kind: 'image',
      mimeTypes: ANY_TYPE,
      anyAnswer: true,
      maxBytes: FILE_MAX_BYTES,
      headers: Object.fromEntries(sent),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline
    })
  } catch {
    // A header with characters HTTP has no room for.
    return null
  }
}

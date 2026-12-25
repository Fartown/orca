/** What the computer hands a phone's page of a file on the web, or a part of it. */
export type PageFileReply = {
  /** Zero while there is no answer yet: it is to be asked for again. */
  status: number
  /** The address that answered, after redirects. */
  url: string
  type: string
  /** All that the site said of its answer, by names in small letters. */
  headers: Record<string, string>
  gzip: boolean
  /** Bytes there are in all, as they are sent. */
  size: number
  bodyBase64: string
}

/** What `markdownEmbed.pageModules` answers with, as JSON in the body of a file. */
export type PageModules = {
  /** The page's own modules, with every address they import from written out. */
  sources: string[]
  modules: { url: string; code: string }[]
}

/** The status of an answer that lacks some of what was asked for; it is not to be kept. */
export const PAGE_FILE_PARTIAL = 206

/** What the computer refuses a request with that never left it, so that the reader may try again. */
export const PAGE_REQUEST_NOT_SENT = 'page_request_not_sent'

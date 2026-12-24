/** What the computer hands a phone's page of a file on the web, or the first part of it. */
export type PageFileReply = {
  /** Zero while the site has not answered a request yet: its answer is to be asked for again. */
  status: number
  /** The address that answered, after redirects. */
  url: string
  type: string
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

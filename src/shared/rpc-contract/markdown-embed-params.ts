import * as z from 'zod'

const ADDRESS_MAX = 8_192

const webAddress = z.string().min(1).max(ADDRESS_MAX)

/** A file on the public web that a page shown on a phone names; the phone has no way there itself. */
export const MarkdownEmbedPageFileParams = z.object({
  url: webAddress,
  headers: z.record(z.string().max(256), z.string().max(ADDRESS_MAX)).optional(),
  /** Goes on with an answer that did not fit one reply. */
  offset: z.number().int().nonnegative().optional()
})

/** The modules a page's own scripts import, however deep, as one answer. */
export const MarkdownEmbedPageModulesParams = z.object({
  /** Addresses of scripts that are modules themselves. */
  entries: z.array(webAddress).max(100),
  /** Text of the modules written in the page. */
  sources: z.array(z.string().max(2_000_000)).max(100),
  /** The page's import map. */
  imports: z.record(z.string(), z.string()),
  headers: z.record(z.string().max(256), z.string().max(ADDRESS_MAX)).optional(),
  offset: z.number().int().nonnegative().optional()
})

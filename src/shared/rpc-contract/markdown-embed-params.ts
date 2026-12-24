import * as z from 'zod'

const ADDRESS_MAX = 8_192

const webAddress = z.string().min(1).max(ADDRESS_MAX)
const headers = z.record(z.string().max(256), z.string().max(ADDRESS_MAX))
/** The phone's name for one request, so that nothing sends it a second time. */
const requestId = z.string().min(1).max(64)
/** As much as one message of the phone's page holds, with room for the rest of it. */
const bodyPart = z.string().max(600_000)

/** A file on the public web that a page shown on a phone names; the phone has no way there itself. */
export const MarkdownEmbedPageFileParams = z.object({
  url: webAddress,
  headers: headers.optional(),
  /** Goes on with an answer that did not fit one reply. */
  offset: z.number().int().nonnegative().optional()
})

/** A request of such a page that may change something at a site. */
export const MarkdownEmbedPageSendParams = z.object({
  id: requestId,
  /** Left out by a phone that only asks for the answer: nothing is sent then. */
  request: z
    .object({
      url: webAddress,
      method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
      headers: headers.optional(),
      /** The body, or the end of one whose beginning came ahead. */
      bodyBase64: bodyPart.optional()
    })
    .optional(),
  offset: z.number().int().nonnegative().optional()
})

/** The beginning of a body too large for one message. */
export const MarkdownEmbedPageBodyParams = z.object({
  id: requestId,
  offset: z.number().int().nonnegative(),
  bodyBase64: bodyPart
})

/** The modules a page's own scripts import, however deep, as one answer. */
export const MarkdownEmbedPageModulesParams = z.object({
  /** Addresses of scripts that are modules themselves. */
  entries: z.array(webAddress).max(100),
  /** Text of the modules written in the page. */
  sources: z.array(z.string().max(2_000_000)).max(100),
  /** The page's import map. */
  imports: z.record(z.string(), z.string()),
  headers: headers.optional(),
  offset: z.number().int().nonnegative().optional()
})

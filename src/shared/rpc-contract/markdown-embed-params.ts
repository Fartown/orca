import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const ADDRESS_MAX = 8_192

const WebAddress = lazyZodSchema(() => z.string().min(1).max(ADDRESS_MAX))
const Headers = lazyZodSchema(() => z.record(z.string().max(256), z.string().max(ADDRESS_MAX)))
/**
 * The phone's name for one thing it asks for. What is asked for comes with the first message alone;
 * by its name, the phone asks for the parts that did not fit one reply, or that it has not got yet.
 */
const AskId = lazyZodSchema(() => z.string().min(1).max(64))
/** As much as one message of the phone's page holds, with room for the rest of it. */
const BodyPart = lazyZodSchema(() => z.string().max(600_000))
const Offset = lazyZodSchema(() => z.number().int().nonnegative())

/** A file on the public web that a page shown on a phone names; the phone has no way there itself. */
export const MarkdownEmbedPageFileParams = lazyZodSchema(() =>
  z.object({
    id: AskId,
    file: z
      .object({
        url: WebAddress,
        method: z.enum(['GET', 'HEAD']).optional(),
        headers: Headers.optional()
      })
      .optional(),
    offset: Offset.optional()
  })
)

/** A request of such a page that may change something at a site. */
export const MarkdownEmbedPageSendParams = lazyZodSchema(() =>
  z.object({
    id: AskId,
    request: z
      .object({
        url: WebAddress,
        method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
        headers: Headers.optional(),
        /** The body, or the end of one whose beginning came ahead. */
        bodyBase64: BodyPart.optional(),
        /** Bytes of the whole body: nothing is sent unless all of them are there. */
        bodySize: Offset
      })
      .optional(),
    offset: Offset.optional()
  })
)

/** The beginning of a body too large for one message. */
export const MarkdownEmbedPageBodyParams = lazyZodSchema(() =>
  z.object({ id: AskId, offset: Offset, bodyBase64: BodyPart })
)

/** The modules a page's own scripts import, however deep, as one answer. */
export const MarkdownEmbedPageModulesParams = lazyZodSchema(() =>
  z.object({
    id: AskId,
    page: z
      .object({
        /** Where the page's own addresses start from, when it says so. */
        base: WebAddress.optional(),
        /** Addresses of scripts that are modules themselves. */
        entries: z.array(WebAddress).max(100),
        /** Text of the modules written in the page. */
        sources: z.array(z.string().max(2_000_000)).max(100),
        /** The page's import map. */
        imports: z.record(z.string(), z.string()),
        headers: Headers.optional()
      })
      .optional(),
    offset: Offset.optional()
  })
)

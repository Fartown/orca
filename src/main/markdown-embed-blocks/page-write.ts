import type { IncomingHttpHeaders, OutgoingHttpHeaders, RequestOptions } from 'node:http'

/** Sent to a site in place of a GET. Without a body it only asks, as HEAD does; with one, an empty one included, it may change something there. */
export type PageWrite = { method: string; body?: Buffer }

/** How a site answered, whatever it answered with. */
export type AnswerHead = { status: number; headers: Record<string, string> }

/** What the fetch behind link previews does differently for the pages a phone runs. */
export const pageWrites = {
  /** As browsers do: most redirects of a POST say where its answer is to be read. */
  redirected<Request extends { write?: PageWrite }>(request: Request, status: number): Request {
    const becomesGet =
      request.write?.body && (status === 303 || (status < 303 && request.write.method === 'POST'))
    return becomesGet ? { ...request, write: undefined } : request
  },
  nodeOptions(headers: OutgoingHttpHeaders, write: PageWrite | undefined): RequestOptions {
    // Node's own client gives a DELETE no length by itself.
    const length = write?.body && { 'content-length': write.body.length }
    return { method: write?.method, headers: { ...headers, ...length } }
  },
  fetchInit: (write: PageWrite | undefined): RequestInit => ({
    method: write?.method,
    body: write?.body && new Uint8Array(write.body)
  }),
  /** Throws when a request that failed at one proxy may have reached the site all the same. */
  assertMayRepeat(write: PageWrite | undefined, error: unknown): void {
    const reason = error instanceof Error ? `${error.message} ${String(error.cause)}` : ''
    if (
      write?.body &&
      !/ERR_(?:PROXY|TUNNEL)_CONNECTION_FAILED|ECONNREFUSED|ENOTFOUND/.test(reason)
    ) {
      throw error
    }
  },
  /** What a site says of its answer, but for the cookies it sets: no page can read those. */
  answerHeaders(headers: IncomingHttpHeaders | Headers): Record<string, string> {
    const said = headers instanceof Headers ? Array.from(headers) : Object.entries(headers)
    return Object.fromEntries(
      said
        .filter(([name]) => !name.startsWith('set-cookie'))
        .map(([name, value]) => [name, String(value)])
    )
  }
}

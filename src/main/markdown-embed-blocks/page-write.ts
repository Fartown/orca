import type { OutgoingHttpHeaders, RequestOptions } from 'node:http'

/** What a request sends to a site besides asking for a file. */
export type PageWrite = { method: string; body: Buffer }

/** What the fetch behind link previews does differently for a request that writes. */
export const pageWrites = {
  /** As browsers do: most redirects of a POST say where its answer is to be read. */
  redirected<Request extends { write?: PageWrite }>(request: Request, status: number): Request {
    const becomesGet = status === 303 || (status < 303 && request.write?.method === 'POST')
    return becomesGet ? { ...request, write: undefined } : request
  },
  /** Node's own client gives a DELETE no length by itself. */
  nodeOptions: (headers: OutgoingHttpHeaders, write: PageWrite | undefined): RequestOptions =>
    write
      ? { method: write.method, headers: { ...headers, 'content-length': write.body.length } }
      : { headers },
  fetchInit: (write: PageWrite | undefined): RequestInit =>
    write ? { method: write.method, body: new Uint8Array(write.body) } : {},
  /** Throws when a request that failed at one proxy may have reached the site all the same. */
  assertMayRepeat(write: PageWrite | undefined, error: unknown): void {
    const reason = error instanceof Error ? `${error.message} ${String(error.cause)}` : ''
    if (write && !/ERR_(?:PROXY|TUNNEL)_CONNECTION_FAILED|ECONNREFUSED|ENOTFOUND/.test(reason)) {
      throw error
    }
  }
}

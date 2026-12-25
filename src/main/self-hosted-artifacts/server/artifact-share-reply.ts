import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { promisify } from 'node:util'
import { createGzip, gzip } from 'node:zlib'

const packed = promisify(gzip)
/** Below this, or packed already, it does not get smaller. */
const MIN_COMPRESSED_BYTES = 1024
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|wasm)\b|image\/svg)/

/** Gzip alone: browsers take Brotli over HTTPS only, and a share is plain HTTP. */
function compresses(
  request: IncomingMessage,
  response: ServerResponse,
  contentType: string,
  size: number
): boolean {
  if (size < MIN_COMPRESSED_BYTES || !COMPRESSIBLE.test(contentType)) {
    return false
  }
  const vary = response.getHeader('Vary')
  response.setHeader('Vary', vary ? `${String(vary)}, Accept-Encoding` : 'Accept-Encoding')
  const accepted = String(request.headers['accept-encoding'] ?? '')
  return /\bgzip\b(?!\s*;\s*q=0(?:\.0*)?\s*(?:,|$))/i.test(accepted)
}

export function sendText(response: ServerResponse, status: number, body: string): void {
  response.statusCode = status
  response.setHeader('Content-Type', 'text/plain; charset=utf-8')
  response.setHeader('Content-Security-Policy', "default-src 'none'")
  response.end(body)
}

export function sendBody(
  request: IncomingMessage,
  response: ServerResponse,
  contentType: string,
  body: string | Buffer
): void {
  response.statusCode = 200
  response.setHeader('Content-Type', contentType)
  response.setHeader('Content-Length', Buffer.byteLength(body))
  response.end(request.method === 'HEAD' ? undefined : body)
}

export async function sendCompressed(
  request: IncomingMessage,
  response: ServerResponse,
  contentType: string,
  body: string
): Promise<void> {
  if (!compresses(request, response, contentType, Buffer.byteLength(body))) {
    sendBody(request, response, contentType, body)
    return
  }
  const bytes = await packed(body)
  response.setHeader('Content-Encoding', 'gzip')
  sendBody(request, response, contentType, bytes)
}

export function streamFile(
  request: IncomingMessage,
  response: ServerResponse,
  input: {
    absolutePath: string
    size: number
    contentType: string
    cacheControl: string
    isCompressed?: boolean
  }
): void {
  const isPacked =
    input.isCompressed === true && compresses(request, response, input.contentType, input.size)
  response.statusCode = 200
  response.setHeader('Content-Type', input.contentType)
  response.setHeader('Cache-Control', input.cacheControl)
  if (isPacked) {
    response.setHeader('Content-Encoding', 'gzip')
  } else {
    response.setHeader('Content-Length', input.size)
  }
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  const stream = createReadStream(input.absolutePath)
  stream.on('error', () => {
    if (response.headersSent) {
      response.destroy()
      return
    }
    response.removeHeader('Content-Encoding')
    sendText(response, 500, 'Error')
  })
  if (!isPacked) {
    stream.pipe(response)
    return
  }
  const gzipped = createGzip()
  gzipped.on('error', () => response.destroy())
  response.on('close', () => stream.destroy())
  stream.pipe(gzipped).pipe(response)
}

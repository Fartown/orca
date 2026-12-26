import type { IncomingMessage } from 'node:http'
import type { z } from 'zod'
import { ARTIFACT_SHARE_COMMENT_LIMITS } from '../../../shared/self-hosted-artifacts/artifact-share-comments-contract'

function readLimitedBody(request: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        request.removeAllListeners('data')
        request.resume()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

export async function readJsonBody<T>(
  request: IncomingMessage,
  schema: z.ZodType<T>
): Promise<{ data: T } | { status: number; error: string }> {
  const raw = await readLimitedBody(request, ARTIFACT_SHARE_COMMENT_LIMITS.requestBytes)
  if (raw === null) {
    return { status: 413, error: 'too-large' }
  }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { status: 400, error: 'invalid-json' }
  }
  const parsed = schema.safeParse(json)
  return parsed.success ? { data: parsed.data } : { status: 400, error: 'invalid-comment' }
}

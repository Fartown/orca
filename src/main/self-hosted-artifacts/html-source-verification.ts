import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import type { ArtifactShareComment } from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'

type SourceLocation = NonNullable<ArtifactShareComment['sourceLocation']>
type Failure = Exclude<SourceLocation['currentSource'], { state: 'verified' }>['reason']
type Anchor = Pick<Partial<ArtifactShareComment>, 'quote' | 'anchorContext' | 'startLine'>

function textAnchor(anchor: Anchor): anchor is Anchor & { quote: string } {
  const html = anchor.anchorContext?.html
  return !!anchor.quote && !!html && !html.element
}

function unavailable(anchor: Anchor, reason: Failure): SourceLocation {
  const evidence = anchor.anchorContext?.html
  return {
    page: 'not-checked',
    currentSource: {
      state: anchor.startLine ? 'stale' : 'unverified',
      reason: !evidence ? 'legacy' : evidence.element ? 'no-static-match' : reason
    }
  }
}

function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return (
    a.ino === b.ino &&
    a.dev === b.dev &&
    a.size === b.size &&
    a.ctimeNs === b.ctimeNs &&
    a.mtimeNs === b.mtimeNs
  )
}

/** Read one bounded snapshot on the execution host. Never send file contents to the caller. */
export async function verifyHtmlSourceFile(
  absolutePath: string,
  anchors: readonly Anchor[]
): Promise<SourceLocation[]> {
  const fail = (reason: Failure): SourceLocation[] =>
    anchors.map((anchor) => unavailable(anchor, reason))
  if (!anchors.some(textAnchor)) {
    return fail('no-static-match')
  }
  const deadline = Date.now() + 2_000
  try {
    const before = await lstat(absolutePath, { bigint: true })
    if (!before.isFile()) {
      return fail('unreadable')
    }
    if (before.size > 32n * 1024n * 1024n) {
      return fail('too-large')
    }
    const file = await open(absolutePath, 'r')
    try {
      if (!sameFile(before, await file.stat({ bigint: true }))) {
        return fail('changed')
      }
      const bytes = Buffer.alloc(Number(before.size))
      let offset = 0
      while (offset < bytes.length) {
        if (Date.now() >= deadline) {
          return fail('timeout')
        }
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) {
          return fail('changed')
        }
        offset += bytesRead
      }
      const { createHtmlSourceVerifier } =
        await import('../../shared/self-hosted-artifacts/html-source-lines')
      const html = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const verify = createHtmlSourceVerifier(html, deadline)
      const fileVersion = createHash('sha256').update(bytes).digest('hex')
      const locations = anchors.map((anchor): SourceLocation => {
        if (!textAnchor(anchor)) {
          return unavailable(anchor, 'no-static-match')
        }
        if (Date.now() >= deadline) {
          return unavailable(anchor, 'timeout')
        }
        const result = verify({ quote: anchor.quote, anchorContext: anchor.anchorContext })
        if ('reason' in result) {
          return unavailable(
            anchor,
            result.reason === 'no-static-match' && anchor.startLine ? 'changed' : result.reason
          )
        }
        return {
          page: 'not-checked',
          currentSource: { state: 'verified', range: { ...result, precision: 'text', fileVersion } }
        }
      })
      return sameFile(before, await lstat(absolutePath, { bigint: true }))
        ? locations
        : fail('changed')
    } finally {
      await file.close()
    }
  } catch {
    return fail('unreadable')
  }
}

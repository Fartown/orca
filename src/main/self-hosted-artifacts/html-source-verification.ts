import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import type { ArtifactShareComment } from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'

type SourceLocation = NonNullable<ArtifactShareComment['sourceLocation']>
type Failure = Exclude<SourceLocation['currentSource'], { state: 'verified' }>['reason']
type Anchor = Pick<Partial<ArtifactShareComment>, 'quote' | 'anchorContext' | 'startLine'>

function unavailable(
  anchor: Anchor,
  reason: Failure,
  edited?: { startLine: number; endLine: number }
): SourceLocation {
  return {
    page: 'not-checked',
    currentSource: {
      state: anchor.startLine ? 'stale' : 'unverified',
      reason,
      ...(edited && { edited })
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

export function verifyHtmlSourceFile(absolutePath: string, anchors: readonly Anchor[]) {
  return verifySourceFile(absolutePath, anchors, 'html')
}

export function verifyMarkdownSourceFile(absolutePath: string, anchors: readonly Anchor[]) {
  return verifySourceFile(absolutePath, anchors, 'markdown')
}

/** Read one bounded snapshot on the execution host. Never send file contents to the caller. */
async function verifySourceFile(
  absolutePath: string,
  anchors: readonly Anchor[],
  format: 'html' | 'markdown'
): Promise<SourceLocation[]> {
  function unsupported(anchor: Anchor): Failure | undefined {
    const evidence = anchor.anchorContext?.html
    if (format === 'markdown' && anchor.anchorContext?.image) {
      return 'no-static-match'
    }
    if (!anchor.quote || (format === 'html') !== !!evidence) {
      return 'legacy'
    }
    return evidence?.element ? 'no-static-match' : undefined
  }
  const fail = (reason: Failure): SourceLocation[] =>
    anchors.map((anchor) => unavailable(anchor, unsupported(anchor) ?? reason))
  if (anchors.every(unsupported)) {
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
      const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const createVerifier =
        format === 'html'
          ? (await import('../../shared/self-hosted-artifacts/html-source-lines'))
              .createHtmlSourceVerifier
          : (await import('../../shared/self-hosted-artifacts/markdown-source-lines'))
              .createMarkdownSourceVerifier
      const verify = createVerifier(source, deadline)
      const fileVersion = createHash('sha256').update(bytes).digest('hex')
      const locations = anchors.map((anchor): SourceLocation => {
        const reason = unsupported(anchor)
        if (reason || !anchor.quote) {
          return unavailable(anchor, reason ?? 'legacy')
        }
        if (Date.now() >= deadline) {
          return unavailable(anchor, 'timeout')
        }
        const result = verify({ quote: anchor.quote, anchorContext: anchor.anchorContext })
        if (Date.now() >= deadline) {
          return unavailable(anchor, 'timeout')
        }
        if ('reason' in result) {
          return unavailable(
            anchor,
            result.reason === 'no-static-match' && anchor.startLine ? 'changed' : result.reason,
            'edited' in result ? result.edited : undefined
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

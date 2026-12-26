import { useEffect, useState } from 'react'
import {
  ARTIFACT_SHARE_REVISION_SEGMENT,
  ArtifactShareRevision
} from '../../../../../shared/self-hosted-artifacts/artifact-share-documents-contract'

const ASK_EVERY_MS = 4000
const NOT_KNOWN = 404

/** Null for one that could not be asked; `undefined` where Orca is too old to say. */
async function fetchRevision(path: string): Promise<ArtifactShareRevision | null | undefined> {
  try {
    const response = await fetch(`/_share/${ARTIFACT_SHARE_REVISION_SEGMENT}${path}`, {
      cache: 'no-store'
    })
    if (response.status === NOT_KNOWN) {
      return undefined
    }
    const parsed = response.ok ? ArtifactShareRevision.safeParse(await response.json()) : null
    return parsed?.success ? parsed.data : null
  } catch {
    return null
  }
}

/** When the document at `path` and its comments last changed, asked for while the page is looked at. */
export function useSharedRevision(path: string): ArtifactShareRevision | null {
  const [known, setKnown] = useState<{ path: string; revision: ArtifactShareRevision } | null>(null)
  useEffect(() => {
    let isCurrent = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async (): Promise<void> => {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible') {
        return
      }
      const revision = await fetchRevision(path)
      if (!isCurrent || revision === undefined) {
        return
      }
      if (revision) {
        setKnown((prior) =>
          prior?.path === path &&
          prior.revision.document === revision.document &&
          prior.revision.comments === revision.comments
            ? prior
            : { path, revision }
        )
      }
      // Another one may have been asked meanwhile.
      clearTimeout(timer)
      timer = setTimeout(() => void ask(), ASK_EVERY_MS)
    }
    const onVisible = (): void => void ask()
    onVisible()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      isCurrent = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [path])
  return known?.path === path ? known.revision : null
}

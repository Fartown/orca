import { useCallback, useEffect, useState } from 'react'

const STORAGE_PREFIX = 'orca.sourceControl.selectedRepoRoot:'

export type RememberedRepoRoot = { key: string; root: string }

/** The storage key that keeps one workspace's selection apart from the same id on another host. */
export function rememberedRepoRootKey(
  hostId: string | null | undefined,
  worktreeId: string
): string {
  return `${hostId ?? 'local'}::${worktreeId}`
}

function readRemembered(storageKey: string): string | null {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`)
  } catch {
    return null
  }
}

function writeRemembered(storageKey: string, root: string): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, root)
  } catch {
    // A browser profile without storage keeps the selection for this mount only.
  }
}

/**
 * The selection to show for `storageKey`: what was remembered for this very key, never a value
 * still held for the key of another workspace. A remembered repository that is no longer listed
 * reads as the fallback until it reappears.
 */
export function resolveRememberedRepoRoot(
  stored: RememberedRepoRoot | null,
  storageKey: string,
  read: (key: string) => string | null,
  fallback: string,
  isValid: (root: string) => boolean
): string {
  const remembered = stored?.key === storageKey ? stored.root : (read(storageKey) ?? fallback)
  return remembered === fallback || isValid(remembered) ? remembered : fallback
}

/** The repository selected in a workspace's Source Control, remembered across panel mounts. */
export function useRememberedRepoRoot(
  storageKey: string,
  fallback: string,
  isValid: (root: string) => boolean
): [string, (root: string) => void] {
  const [stored, setStored] = useState<RememberedRepoRoot | null>(null)

  useEffect(() => {
    setStored({ key: storageKey, root: readRemembered(storageKey) ?? fallback })
  }, [storageKey, fallback])

  const selected = resolveRememberedRepoRoot(stored, storageKey, readRemembered, fallback, isValid)
  const select = useCallback(
    (root: string): void => {
      setStored({ key: storageKey, root })
      writeRemembered(storageKey, root)
    },
    [storageKey]
  )
  return [selected, select]
}

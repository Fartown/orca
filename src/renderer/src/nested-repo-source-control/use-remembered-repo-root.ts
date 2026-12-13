import { useCallback, useEffect, useState } from 'react'

const STORAGE_PREFIX = 'orca.sourceControl.selectedRepoRoot:'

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
 * The repository selected in a workspace's Source Control, remembered across panel mounts.
 * A remembered repository that is no longer listed reads as the fallback until it reappears.
 */
export function useRememberedRepoRoot(
  storageKey: string,
  fallback: string,
  isValid: (root: string) => boolean
): [string, (root: string) => void] {
  const [stored, setStored] = useState<string>(() => readRemembered(storageKey) ?? fallback)

  useEffect(() => {
    setStored(readRemembered(storageKey) ?? fallback)
  }, [storageKey, fallback])

  const selected = stored === fallback || isValid(stored) ? stored : fallback
  const select = useCallback(
    (root: string): void => {
      setStored(root)
      writeRemembered(storageKey, root)
    },
    [storageKey]
  )
  return [selected, select]
}

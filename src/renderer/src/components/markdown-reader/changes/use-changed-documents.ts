import { useEffect, useState } from 'react'
import { readModifiedAt } from '../document-info/use-modified-at'
import type { ReaderDocument } from '../reader-document'
import { readSeenMarks, type SeenMark } from './seen-version-storage'
import { seenKey } from './seen-versions'

const NONE: ReadonlySet<string> = new Set()

/** Of the listed documents, those that were read here before and have changed since. */
export function useChangedDocuments({ file, group }: ReaderDocument): ReadonlySet<string> {
  const [changed, setChanged] = useState(NONE)
  const { inOrder } = group
  useEffect(() => {
    let isCurrent = true
    const refresh = async (): Promise<void> => {
      const seen = await readSeenMarks().catch((): SeenMark[] => [])
      const marks = new Map(seen.map(({ key, modifiedAt }) => [key, modifiedAt]))
      // Only what was read here is asked for, which is a few even of a long list.
      const read = inOrder.flatMap(({ filePath, relativePath }) => {
        const at = marks.get(seenKey(file, filePath))
        return at && relativePath !== file.relativePath ? [{ filePath, relativePath, at }] : []
      })
      const found = await Promise.all(
        read.map(async ({ filePath, relativePath, at }) => {
          const modifiedAt = await readModifiedAt(file, filePath)
          return modifiedAt !== null && modifiedAt > at ? relativePath : null
        })
      )
      if (isCurrent) {
        const next = new Set(found.filter((path) => path !== null))
        setChanged((prior) =>
          prior.size === next.size && [...next].every((path) => prior.has(path)) ? prior : next
        )
      }
    }
    const onFocus = (): void => void refresh()
    onFocus()
    window.addEventListener('focus', onFocus)
    return () => {
      isCurrent = false
      window.removeEventListener('focus', onFocus)
    }
  }, [file, inOrder])
  return changed
}

import { useEffect, useState } from 'react'
import { escapeLiteralPercent } from '../../../shared/file-links/file-uri-path'

/** Reads the files the tags of a document name, the way its surface reads the images it names. */
export type EmbedFiles = {
  /** One name for a file however it is written, or null when the path leads nowhere. */
  key: (path: string) => string | null
  read: (path: string) => Promise<string>
  /** Tells when files may have changed since they were read. */
  subscribe: (listener: () => void) => () => void
}

/** A file path as a link would write it: `#`, `?` and a lone `%` are part of a file's name. */
export const embedFileHref = (path: string): string =>
  escapeLiteralPercent(path).replaceAll('#', '%23').replaceAll('?', '%3F')

const REMEMBERED = 30
/** What was read last, so a block that comes back shows at once. */
const remembered = new Map<string, string>()

function remember(key: string, text: string): void {
  remembered.delete(key)
  remembered.set(key, text)
  const oldest = remembered.size > REMEMBERED ? remembered.keys().next().value : undefined
  if (oldest !== undefined) {
    remembered.delete(oldest)
  }
}

type EmbedFile =
  | { state: 'reading' }
  | { state: 'read'; text: string }
  | { state: 'unreadable'; retry: () => void }

/** The text of a file, read once `wanted` and again when it may have changed. */
export function useEmbedFile(files: EmbedFiles | null, path: string, wanted: boolean): EmbedFile {
  const key = files?.key(path) ?? null
  const [result, setResult] = useState<{ key: string; text: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => files?.subscribe(() => setAttempt((count) => count + 1)), [files])
  useEffect(() => {
    if (!files || key === null || !wanted) {
      return
    }
    let current = true
    const settle = (text: string | null): void => {
      if (!current) {
        return
      }
      if (text !== null) {
        remember(key, text)
      }
      // A host that went away does not take back what it has already sent.
      setResult((last) =>
        text === null && last?.key === key && last.text !== null ? last : { key, text }
      )
    }
    files.read(path).then(settle, () => settle(null))
    return () => {
      current = false
    }
  }, [attempt, files, key, path, wanted])

  const text = key === null ? null : result?.key === key ? result.text : remembered.get(key)
  if (text === undefined) {
    return { state: 'reading' }
  }
  return text === null
    ? { state: 'unreadable', retry: () => setAttempt((count) => count + 1) }
    : { state: 'read', text }
}

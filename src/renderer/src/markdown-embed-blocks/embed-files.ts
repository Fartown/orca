import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createEditorWatcherReloadCoalescer } from '@/components/editor/external-changes/editor-watcher-reload-coalescer'
import { BoundedMap } from '../../../shared/collections/bounded-map'
import { escapeLiteralPercent } from '../../../shared/file-links/file-uri-path'

/** Reads the files the tags of a document name, the way its surface reads the images it names. */
export type EmbedFiles = {
  /** One name for a file however it is written, or null when the path leads nowhere. */
  key: (path: string) => string | null
  /** The text of a file, or null when it could not be had just now; rejects when there is none. */
  read: (path: string) => Promise<string | null>
  /** Tells when a file may have changed since it was read, and `onStir` as soon as anything happens to it. */
  subscribe: (path: string, listener: () => void, onStir: () => void) => () => void
}

/** A file path as a link would write it: `#`, `?` and a lone `%` are part of a file's name. */
export const embedFileHref = (path: string): string =>
  escapeLiteralPercent(path).replaceAll('#', '%23').replaceAll('?', '%3F')

/** A build empties its folder before it writes the files again. */
const GONE_MS = 1000

/** What was read last, so a block that comes back shows at once. */
const remembered = new BoundedMap<string, string>({
  maxEntries: 30,
  maxBytes: 32 * 1024 * 1024,
  sizeOf: (text) => text.length * 2
})

type EmbedFile = (
  | { state: 'reading' }
  | { state: 'read'; text: string }
  | { state: 'unreadable' }
) & {
  /** Reads the file again, and says whether there was anything to read. */
  reread: () => Promise<boolean>
}

/** The text of a file, read once `wanted` and again when it may have changed. */
export function useEmbedFile(files: EmbedFiles | null, path: string, wanted: boolean): EmbedFile {
  const key = files?.key(path) ?? null
  const [result, setResult] = useState<{ key: string; text: string | null } | null>(null)
  const text = key === null ? null : result?.key === key ? result.text : remembered.peek(key)
  const known = useRef<string | null>(null)
  useLayoutEffect(() => {
    known.current = text ?? null
  })
  const turn = useRef(0)
  const clearing = useRef<number | undefined>(undefined)
  const reread = useCallback(async (): Promise<boolean> => {
    if (!files || key === null) {
      return false
    }
    turn.current += 1
    const asked = turn.current
    const read = await files.read(path).then(
      (sent) => ({ sent }),
      () => null
    )
    // What was read before stands until the file is known to be gone, and to stay so.
    const latest = read && (read.sent ?? known.current)
    const show = (): void => {
      if (asked !== turn.current) {
        return
      }
      if (latest === null) {
        remembered.delete(key)
      } else {
        remembered.set(key, latest)
      }
      setResult({ key, text: latest })
    }
    if (read === null && known.current !== null) {
      window.clearTimeout(clearing.current)
      clearing.current = window.setTimeout(show, GONE_MS)
    } else {
      show()
    }
    return typeof read?.sent === 'string'
  }, [files, key, path, setResult])
  useEffect(() => {
    if (!wanted) {
      return
    }
    // A file that keeps changing must not keep a far host's answer from landing.
    const reads = createEditorWatcherReloadCoalescer()
    const follow = (): void =>
      reads.run(path, async () => {
        await reread()
      })
    follow()
    // A file that is being written again is not gone.
    const stop = files?.subscribe(path, follow, () => window.clearTimeout(clearing.current))
    return () => {
      stop?.()
      reads.dispose()
      turn.current += 1
    }
  }, [files, path, reread, wanted])

  return text === undefined
    ? { state: 'reading', reread }
    : text === null
      ? { state: 'unreadable', reread }
      : { state: 'read', text, reread }
}

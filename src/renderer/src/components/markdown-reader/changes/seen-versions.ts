import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { buildFileViewPreferenceKey } from '../../../lib/editor/appearance/file-view-preference-storage'
import { readModifiedAt } from '../document-info/use-modified-at'
import { documentChanges, sourceBlocks, type DocumentChange } from './document-blocks'
import { readSeenVersion, writeSeenVersion, type SeenVersion } from './seen-version-storage'

/** Of a longer one only digests are kept: they say where it changed, not what was there. */
const WHOLE_UP_TO = 600_000
const SAVE_AFTER_MS = 800

export const seenKey = (file: OpenFile, filePath = file.filePath): string =>
  buildFileViewPreferenceKey({ ...file, filePath })

function digest(text: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x85ebca6b) + index
  }
  return `${text.length}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

/** Read from storage when a document is first shown; null once it is known that there is none. */
const versions = new Map<string, SeenVersion | null>()
const listeners = new Set<() => void>()

function setVersion(key: string, version: SeenVersion | null): void {
  versions.set(key, version)
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const textsOf = (content: string, isWhole: boolean): string[] =>
  sourceBlocks(content).map(({ text }) => (isWhole ? text : digest(text)))

/** Nothing is different in a document from now on until it changes again. */
export async function markSeen(file: OpenFile, content: string): Promise<void> {
  const key = seenKey(file)
  const isWhole = content.length <= WHOLE_UP_TO
  const version: SeenVersion = {
    key,
    readAt: Date.now(),
    modifiedAt: null,
    isWhole,
    blocks: textsOf(content, isWhole),
    ...(isWhole ? { source: content } : {})
  }
  setVersion(key, version)
  const modifiedAt = await readModifiedAt(file, file.filePath)
  try {
    await writeSeenVersion({ ...version, modifiedAt })
  } catch {
    // Reading does not depend on storage.
  }
}

const isSame = (version: SeenVersion, content: string): boolean => {
  const now = textsOf(content, version.isWhole)
  return (
    now.length === version.blocks.length && now.every((text, at) => text === version.blocks[at])
  )
}

export type SeenChanges = {
  changes: DocumentChange[]
  /** What was read, to show in the text what is different; null for a document that is too long. */
  before: string | null
}
const NONE: SeenChanges = { changes: [], before: null }

export function useSeenChanges(file: OpenFile, content: string): SeenChanges {
  const key = seenKey(file)
  const version = useSyncExternalStore(subscribe, () => versions.get(key))
  return useMemo(() => {
    if (!version) {
      return NONE
    }
    const now = sourceBlocks(content)
    const { isWhole, blocks, source } = version
    return {
      // Of one that was read with an earlier Orca, only the blocks are there.
      before: isWhole ? (source ?? blocks.join('\n\n')) : null,
      changes: documentChanges(
        blocks,
        isWhole ? now : now.map((block) => ({ ...block, text: digest(block.text) }))
      )
    }
  }, [version, content])
}

/** Remembers a document as it is read, in any view: what the reader types is not a change to them. */
export function KeepSeenVersion({ file, content }: { file: OpenFile; content: string }): null {
  const key = seenKey(file)
  const shown = useRef<{ key: string; content: string } | null>(null)
  useEffect(() => {
    const before = shown.current?.key === key ? shown.current.content : null
    shown.current = { key, content }
    const known = versions.get(key)
    if (known === undefined) {
      let isCurrent = true
      void readSeenVersion(key)
        .catch(() => null)
        .then((stored) => {
          if (!isCurrent || versions.has(key)) {
            return
          }
          if (stored && !isSame(stored, content)) {
            setVersion(key, stored)
          } else {
            void markSeen(file, content)
          }
        })
      return () => {
        isCurrent = false
      }
    }
    if (!file.isDirty || before === null || !known || !isSame(known, before)) {
      return
    }
    setVersion(key, {
      ...known,
      blocks: textsOf(content, known.isWhole),
      ...(known.isWhole ? { source: content } : {})
    })
    const timer = setTimeout(() => void markSeen(file, content), SAVE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [key, file, content])
  return null
}

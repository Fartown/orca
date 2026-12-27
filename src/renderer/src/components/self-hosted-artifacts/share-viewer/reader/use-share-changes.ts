import { useEffect, useMemo, useState } from 'react'
import { compareMarkdown } from '@/components/markdown-reader/changes/compare-markdown'
import type { ComparedDocument } from '@/components/markdown-reader/changes/compare-documents'
import {
  readSeenMarks,
  readSeenVersion,
  writeSeenVersion,
  type SeenMark
} from '@/components/markdown-reader/changes/seen-version-storage'
import { useTranslate } from '@/i18n/use-translate'
import { SHARE_COMMENT_CHROME_ATTRIBUTE } from '../share-comment-blocks'
import { shareKey } from './share-key'
import type { ShareDocumentGroup } from './use-share-documents'

/** A longer one is not kept, so nothing can be compared with it. */
const KEPT_UP_TO = 600_000
/** What was taken out is not text that a comment can be on. */
const REMOVED = { [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }

const keyOf = (relativePath: string): string => `share:${shareKey(relativePath)}`

async function remember(
  relativePath: string,
  source: string,
  modifiedAt: number | null
): Promise<void> {
  try {
    await writeSeenVersion({
      key: keyOf(relativePath),
      readAt: Date.now(),
      modifiedAt,
      isWhole: true,
      blocks: [],
      ...(source.length <= KEPT_UP_TO ? { source } : {})
    })
  } catch {
    // Reading does not depend on storage.
  }
}

export type ShareChanges = {
  /** What changed since this browser marked the document as read; null for nothing. */
  compared: ComparedDocument | null
  markRead: () => void
  /** Others of the group that changed after they were read here. */
  changedDocuments: ReadonlySet<string>
}

export function useShareChanges({
  relativePath,
  markdown,
  titleLine,
  isReady,
  group
}: {
  relativePath: string
  markdown: string
  titleLine: number | null
  /** The comparison waits for the text itself. */
  isReady: boolean
  group: ShareDocumentGroup | null
}): ShareChanges {
  const t = useTranslate()
  const [before, setBefore] = useState<string | null>(null)
  const [changedDocuments, setChangedDocuments] = useState<ReadonlySet<string>>(new Set())
  const modifiedAt = group?.byPath.get(relativePath)?.modifiedAt ?? null

  useEffect(() => {
    let isCurrent = true
    void readSeenVersion(keyOf(relativePath))
      .catch(() => null)
      .then((seen) => {
        if (!isCurrent) {
          return
        }
        if (seen?.source !== undefined && seen.source !== markdown) {
          setBefore(seen.source)
        } else {
          void remember(relativePath, markdown, modifiedAt)
        }
      })
    return () => {
      isCurrent = false
    }
  }, [relativePath, markdown, modifiedAt])

  useEffect(() => {
    if (!group) {
      return
    }
    let isCurrent = true
    void readSeenMarks()
      .catch((): SeenMark[] => [])
      .then((marks) => {
        const seen = new Map(marks.map(({ key, modifiedAt: at }) => [key, at]))
        if (isCurrent) {
          setChangedDocuments(
            new Set(
              [...group.byPath.values()].flatMap((document) => {
                const at = seen.get(keyOf(document.relativePath))
                return typeof at === 'number' && document.modifiedAt > at
                  ? [document.relativePath]
                  : []
              })
            )
          )
        }
      })
    return () => {
      isCurrent = false
    }
  }, [group])

  const compared = useMemo(() => {
    if (before === null || !isReady) {
      return null
    }
    const result = compareMarkdown(before, markdown, {
      titleLine,
      removedProperties: REMOVED,
      footnoteLabel: t('markdownReader.footnotes', 'Footnotes'),
      noteOnRemoved: (count) =>
        t('markdownReader.changes.removedHere', '{{count}} paragraphs were removed here', {
          count,
          defaultValue_one: '{{count}} paragraph was removed here'
        })
    })
    return result.changes > 0 ? result : null
  }, [before, markdown, titleLine, isReady, t])

  // Only something that is not shown is different, such as the space between two blocks.
  const isSameToRead = before !== null && isReady && compared === null
  useEffect(() => {
    if (isSameToRead) {
      void remember(relativePath, markdown, modifiedAt)
    }
  }, [isSameToRead, relativePath, markdown, modifiedAt])

  return {
    compared,
    changedDocuments,
    markRead: () => {
      setBefore(null)
      void remember(relativePath, markdown, modifiedAt)
    }
  }
}

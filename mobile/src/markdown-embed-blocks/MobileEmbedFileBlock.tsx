import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { MobileLoadErrorState, MobileStateView } from '../components/feedback/MobileStateView'
import { MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { useRetryOnReadyResource } from '../files/preview/use-mobile-file-preview-load'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import {
  MobileEmbedDocumentContext,
  readMobileEmbedFile,
  workspacePathBeside,
  type MobileEmbedDocument
} from './mobile-embed-files'

type Read = { text?: string; error?: unknown }

/** A block whose content is in a file beside the document; `fallback` where no such file can be read. */
export function MobileEmbedFileBlock({
  language,
  path,
  draw,
  fallback
}: {
  language: string
  path: string
  draw: (text: string) => ReactNode
  fallback: ReactNode
}) {
  const document = useContext(MobileEmbedDocumentContext)
  const relativePath = document && workspacePathBeside(document.path, path)
  return document && relativePath ? (
    <FileContent
      key={relativePath}
      document={document}
      relativePath={relativePath}
      label={language}
      draw={draw}
    />
  ) : (
    fallback
  )
}

function FileContent({
  document,
  relativePath,
  label,
  draw
}: {
  document: MobileEmbedDocument
  relativePath: string
  label: string
  draw: (text: string) => ReactNode
}) {
  const t = useMobileTranslation()
  const { client, connected, worktreeId } = document
  const [{ text, error }, setRead] = useState<Read>({})
  const [attempt, setAttempt] = useState(0)
  const host = connected ? client : null
  const hostRef = useRef(host)
  useEffect(() => {
    hostRef.current = host
  })
  const retry = (): void => {
    setRead({})
    setAttempt((value) => value + 1)
  }
  useRetryOnReadyResource(host, text !== undefined, retry)
  useEffect(() => {
    if (!hostRef.current) {
      return
    }
    let shown = true
    void readMobileEmbedFile(hostRef.current, worktreeId, relativePath).then(
      (content) => shown && setRead({ text: content }),
      (reason: unknown) => shown && setRead({ error: reason })
    )
    return () => {
      shown = false
    }
  }, [attempt, relativePath, worktreeId])

  if (text?.trim()) {
    return draw(text)
  }
  return (
    <MermaidFrame label={label}>
      {error !== undefined ? (
        <MobileLoadErrorState error={error} onRetry={retry} />
      ) : text === undefined ? (
        <MobileStateView loading title={t('common.loading', 'Loading…')} />
      ) : (
        <MobileStateView title={t('files.filePreviewBody.emptyFile', 'Empty file')} />
      )}
    </MermaidFrame>
  )
}

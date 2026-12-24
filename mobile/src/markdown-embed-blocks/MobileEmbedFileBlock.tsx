import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { MobileLoadErrorState, MobileStateView } from '../components/feedback/MobileStateView'
import { MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { workspacePathBeside } from '../files/markdown/mobile-markdown-image-source'
import { useRetryOnReadyResource } from '../files/preview/use-mobile-file-preview-load'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useNearScreen } from './html-box/use-near-screen'
import {
  MobileEmbedDocumentContext,
  readMobileEmbedFile,
  type MobileEmbedDocument
} from './mobile-embed-files'

type Read = { text?: string; error?: unknown }

type Draw = {
  draw: (text: string) => ReactNode
  /** Stands in for the block until the file is read, which then waits for the reader to get near. */
  place?: ReactNode
}

/** A block whose content is in a file beside the document; `fallback` where no such file can be read. */
export function MobileEmbedFileBlock({
  language,
  path,
  fallback,
  ...draw
}: {
  language: string
  path: string
  fallback: ReactNode
} & Draw) {
  const document = useContext(MobileEmbedDocumentContext)
  const relativePath = document && workspacePathBeside(document.path, path)
  return document && relativePath ? (
    <FileContent
      key={relativePath}
      document={document}
      relativePath={relativePath}
      label={language}
      {...draw}
    />
  ) : (
    fallback
  )
}

function FileContent({
  document,
  relativePath,
  label,
  draw,
  place
}: {
  document: MobileEmbedDocument
  relativePath: string
  label: string
} & Draw) {
  const t = useMobileTranslation()
  const { client, connected, worktreeId } = document
  const [{ text, error }, setRead] = useState<Read>({})
  const [attempt, setAttempt] = useState(0)
  const placeRef = useRef<HTMLDivElement>(null)
  const near = useNearScreen(placeRef)
  const [wanted, setWanted] = useState(!place)
  if (near && !wanted) {
    setWanted(true)
  }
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
    if (!wanted || !hostRef.current) {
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
  }, [attempt, relativePath, wanted, worktreeId])

  if (text?.trim()) {
    return draw(text)
  }
  if (place && text === undefined && error === undefined) {
    return <div ref={placeRef}>{place}</div>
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

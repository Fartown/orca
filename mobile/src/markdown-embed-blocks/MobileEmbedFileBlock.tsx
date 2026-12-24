import { useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { MobileLoadErrorState, MobileStateView } from '../components/feedback/MobileStateView'
import { MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { workspacePathBeside } from '../files/markdown/mobile-markdown-image-source'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useNearScreen } from './html-box/use-near-screen'
import {
  MobileEmbedDocumentContext,
  MobileEmbedRefreshContext,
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

/** How often the reader has come back to the app. */
function useReturns(): number {
  const [returns, setReturns] = useState(0)
  useEffect(() => {
    const changes = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setReturns((count) => count + 1)
      }
    })
    return () => changes.remove()
  }, [])
  return returns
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
  // Out of contact nothing is read, and once back in contact all is read again.
  const host = connected ? client : null
  const refreshes = useContext(MobileEmbedRefreshContext)
  const returns = useReturns()
  const read = useEffectEvent((from: MobileFilePreviewRpcSender) =>
    readMobileEmbedFile(from, worktreeId, relativePath, text !== undefined)
  )
  useEffect(() => {
    if (!wanted || !host) {
      return
    }
    let isLatest = true
    void read(host).then(
      (content) => isLatest && setRead((now) => (now.text === content ? now : { text: content })),
      // What has been read stays when it cannot be read again.
      (reason: unknown) =>
        isLatest && setRead((now) => (now.text === undefined ? { error: reason } : now))
    )
    return () => {
      isLatest = false
    }
  }, [attempt, host, refreshes, relativePath, returns, wanted, worktreeId])
  const retry = (): void => {
    setRead({})
    setAttempt((value) => value + 1)
  }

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

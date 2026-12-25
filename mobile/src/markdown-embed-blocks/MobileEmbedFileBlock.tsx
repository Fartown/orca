import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { MobileLoadErrorState, MobileStateView } from '../components/feedback/MobileStateView'
import { MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useRouteShown } from '../navigation/route-shown'
import { useNearScreen } from './html-box/use-near-screen'
import {
  MobileEmbedDocumentContext,
  MobileEmbedRefreshContext,
  MobileLostDocumentContext,
  type MobileEmbedDocument
} from './mobile-embed-document'
import { canBeBeside, readMobileEmbedFile, type MobileEmbedFileText } from './mobile-embed-files'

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
  return document && canBeBeside(document, path) ? (
    <FileContent key={path} document={document} path={path} label={language} {...draw} />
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
  path,
  label,
  draw,
  place
}: {
  document: MobileEmbedDocument
  path: string
  label: string
} & Draw) {
  const t = useMobileTranslation()
  const { client, connected, worktreeId, path: documentPath } = document
  const [{ text, error: readError }, setRead] = useState<Read>({})
  const lost = useContext(MobileLostDocumentContext)
  const error = readError ?? (documentPath === null ? lost?.error : undefined)
  const [attempt, setAttempt] = useState(0)
  const placeRef = useRef<HTMLDivElement>(null)
  const near = useNearScreen(placeRef)
  const [wanted, setWanted] = useState(!place)
  if (near && !wanted) {
    setWanted(true)
  }
  // Out of contact or out of sight nothing is read, and once back all is read again.
  const host = useRouteShown() && connected ? client : null
  const refreshes = useContext(MobileEmbedRefreshContext)
  const returns = useReturns()
  const heldRef = useRef<MobileEmbedFileText | null>(null)
  const isAgainRef = useRef(false)
  useEffect(() => {
    if (!wanted || !host || documentPath === null) {
      return
    }
    const left = new AbortController()
    const { signal } = left
    const file = { worktreeId, documentPath, path }
    const asked = { held: heldRef.current, isAgain: isAgainRef.current, signal }
    isAgainRef.current = true
    void readMobileEmbedFile(host, file, asked).then(
      (found) => {
        if (!signal.aborted) {
          heldRef.current = found
          setRead((now) => (now.text === found.content ? now : { text: found.content }))
        }
      },
      // What has been read stays when it cannot be read again.
      (reason: unknown) =>
        signal.aborted || setRead((now) => (now.text === undefined ? { error: reason } : now))
    )
    return () => left.abort()
  }, [attempt, documentPath, host, path, refreshes, returns, wanted, worktreeId])
  const retry = (): void => {
    lost?.retry()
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

import { createContext } from 'react'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'

/** The document that blocks stand in, on the host that has the files beside it. */
export type MobileEmbedDocument = {
  client: MobileFilePreviewRpcSender | null
  connected: boolean
  worktreeId: string
  /** Null while its host has yet to say where it is. */
  path: string | null
}

export const MobileEmbedDocumentContext = createContext<MobileEmbedDocument | null>(null)

/** Why its host could not say where the document is, and what asks once more. */
export type MobileLostDocument = { error: unknown; retry: () => void }
export const MobileLostDocumentContext = createContext<MobileLostDocument | null>(null)

/** Another number each time the reader has asked for the document again. */
export const MobileEmbedRefreshContext = createContext(0)

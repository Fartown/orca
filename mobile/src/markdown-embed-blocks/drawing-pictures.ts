import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { svgMarkupDataUri } from '../../../src/shared/file-preview/svg-document'
import {
  withPictures,
  type BringPicture
} from '../../../src/shared/markdown-embed-blocks/board/board-pictures'
import { useRouteShown } from '../navigation/route-shown'
import { pageFilesFrom } from './html-box/page-files'
import { usePageContact, type PageContact } from './html-box/use-page-contact'
import { MobileEmbedDocumentContext } from './mobile-embed-document'

/** The computer the document around a drawing came from. */
export function useDocumentContact(): PageContact {
  const document = useContext(MobileEmbedDocumentContext)
  return usePageContact(document?.connected ? document.client : null)
}

/** The phone's page may show pictures of the web but not read them; the computer can. */
export async function pictureFromComputer(
  contact: PageContact,
  address: string,
  signal?: AbortSignal
): Promise<Blob> {
  const { type, body } = await pageFilesFrom(contact, signal).file(address)
  return new Blob([new Uint8Array(body)], { type })
}

const notYet: BringPicture = () => Promise.reject(new Error('Still to come'))

/** A drawing as an image, which loads nothing itself: what it shows from the web is put into it. */
export function useDrawingImage(markup: string | null): string | null {
  const contact = useDocumentContact()
  const isConnected = useContext(MobileEmbedDocumentContext)?.connected ?? false
  const mayAsk = useRouteShown() && isConnected
  const [whole, setWhole] = useState<{ markup: string; uri: string } | null>(null)
  const doneRef = useRef<string | null>(null)
  // Runs again once the drawing is in sight and the phone in contact, for what could not come before.
  useEffect(() => {
    if (markup === null || doneRef.current === markup) {
      return
    }
    const closed = new AbortController()
    const fill = async (bring: BringPicture): Promise<void> => {
      const filled = await withPictures(markup, bring)
      if (!closed.signal.aborted && filled !== markup) {
        const next = { markup, uri: svgMarkupDataUri(filled) }
        setWhole((now) => (bring === notYet && now?.markup === markup ? now : next))
      }
    }
    const fillAll = async (): Promise<void> => {
      await fill(notYet)
      if (closed.signal.aborted || !mayAsk) {
        return
      }
      let isDone = true
      await fill((address) =>
        pictureFromComputer(contact, address, closed.signal).catch((error: unknown) => {
          isDone = false
          throw error
        })
      )
      if (isDone && !closed.signal.aborted) {
        doneRef.current = markup
      }
    }
    void fillAll()
    return () => closed.abort()
  }, [contact, markup, mayAsk])
  return useMemo(() => {
    if (markup === null) {
      return null
    }
    return whole?.markup === markup ? whole.uri : svgMarkupDataUri(markup)
  }, [markup, whole])
}

import { useContext, useEffect, useMemo, useState } from 'react'
import { svgMarkupDataUri } from '../../../src/shared/file-preview/svg-document'
import {
  withPictures,
  type BringPicture
} from '../../../src/shared/markdown-embed-blocks/board/board-pictures'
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
  const { pageFilesFrom } = await import('./html-box/page-engine')
  const { type, body } = await pageFilesFrom(contact, signal).file(address)
  return new Blob([new Uint8Array(body)], { type })
}

const notYet: BringPicture = () => Promise.reject(new Error('Still to come'))

/** A drawing as an image, which loads nothing itself: what it shows from the web is put into it. */
export function useDrawingImage(markup: string | null): string | null {
  const contact = useDocumentContact()
  const isConnected = useContext(MobileEmbedDocumentContext)?.connected ?? false
  const [whole, setWhole] = useState<{ markup: string; uri: string } | null>(null)
  // Runs again once the phone is back in contact, for what could not come without it.
  useEffect(() => {
    if (markup === null) {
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
    void fill(notYet).then(() => {
      if (!closed.signal.aborted && isConnected) {
        void fill((address) => pictureFromComputer(contact, address, closed.signal))
      }
    })
    return () => closed.abort()
  }, [contact, isConnected, markup])
  return useMemo(() => {
    if (markup === null) {
      return null
    }
    return whole?.markup === markup ? whole.uri : svgMarkupDataUri(markup)
  }, [markup, whole])
}

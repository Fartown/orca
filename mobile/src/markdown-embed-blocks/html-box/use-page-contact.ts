import { useEffect, useState } from 'react'
import type { MobileFilePreviewRpcSender } from '../../files/preview/mobile-file-preview-operations'

/** The computer a document came from, as far as the phone's connection to it goes. */
export type PageContact = {
  /** Null while the phone is out of contact with it. */
  client: () => MobileFilePreviewRpcSender | null
  /** Settles as soon as there is contact. */
  back: () => Promise<void>
}

/** One object for as long as a block lives, whatever its connection does meanwhile. */
export function usePageContact(client: MobileFilePreviewRpcSender | null): PageContact {
  const [contact] = useState(() => {
    let now: MobileFilePreviewRpcSender | null = null
    let waiting: (() => void)[] = []
    return {
      client: () => now,
      back: () => (now ? Promise.resolve() : new Promise<void>((resolve) => waiting.push(resolve))),
      set(next: MobileFilePreviewRpcSender | null) {
        now = next
        if (next) {
          waiting.forEach((resolve) => resolve())
          waiting = []
        }
      }
    }
  })
  useEffect(() => contact.set(client), [client, contact])
  return contact
}

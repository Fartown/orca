import { useEffect, useState } from 'react'
import type { MobileFilePreviewRpcSender } from '../../files/preview/mobile-file-preview-operations'

/** The computer a document came from, as far as the phone's connection to it goes. */
export type PageContact = {
  /** Null while the phone is out of contact with it. */
  client: () => MobileFilePreviewRpcSender | null
  /** Settles the next time the phone gets in contact, not for the contact there is now. */
  back: () => Promise<void>
}

export function createPageContact(): PageContact & {
  set: (client: MobileFilePreviewRpcSender | null) => void
} {
  let now: MobileFilePreviewRpcSender | null = null
  let settle = (): void => undefined
  const awaitContact = (): Promise<void> => new Promise((resolve) => (settle = resolve))
  let next = awaitContact()
  return {
    client: () => now,
    back: () => next,
    set(client) {
      now = client
      if (client) {
        settle()
        next = awaitContact()
      }
    }
  }
}

/** One object for as long as a block lives, whatever its connection does meanwhile. */
export function usePageContact(client: MobileFilePreviewRpcSender | null): PageContact {
  const [contact] = useState(createPageContact)
  useEffect(() => contact.set(client), [client, contact])
  return contact
}

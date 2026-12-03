import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { sha256 } from '../../../shared/hashing/sha256'
import { bytesToHex } from '../../../shared/hashing/orca-hook-content-hash'
import type { JSONContent } from '@tiptap/react'
import { promptLeafString } from '@/components/native-chat/composer/editor/native-chat-prompt-document-text'

export const RECIPIENT_NODE = 'workspaceSessionRecipient'

export type WorkspaceRecipient = {
  kind: 'workspaceSession'
  label: string
  token: string
  recipientRef: string
  replyTo: string
  nonce: string
}

export function newWorkspaceRecipient(
  label: string,
  recipientRef: string,
  replyTo = ''
): WorkspaceRecipient {
  return {
    kind: 'workspaceSession',
    label,
    token: `#${label}`,
    recipientRef,
    replyTo,
    nonce: createNonSecureContextUuid()
  }
}

/** Pasted text never creates an address. Only a node inserted by a pick or reply supplies one. */
export function workspaceRecipientDraft(doc: JSONContent | undefined) {
  if (!doc) {
    return null
  }
  let recipient: WorkspaceRecipient | undefined
  let unsupported = false
  const body: string[] = []
  const rendered: string[] = []
  for (const [i, block] of (doc.content ?? []).entries()) {
    if (i > 0) {
      body.push('\n')
      rendered.push('\n')
    }
    for (const node of block.content ?? []) {
      const text = promptLeafString(node.type, node.attrs, node.text)
      rendered.push(text)
      if (node.type === RECIPIENT_NODE) {
        unsupported ||= Boolean(recipient)
        const attribute = (key: string): string => {
          const value: unknown = node.attrs?.[key]
          return typeof value === 'string' ? value : ''
        }
        recipient = {
          kind: 'workspaceSession',
          label: attribute('label'),
          token: text,
          recipientRef: attribute('recipientRef'),
          replyTo: attribute('replyTo'),
          nonce: attribute('nonce')
        }
      } else {
        unsupported ||= node.type !== 'text' && node.type !== 'hardBreak'
        body.push(text)
      }
    }
  }
  return recipient
    ? { recipient, body: body.join('').trim(), text: rendered.join(''), unsupported }
    : null
}

/** Editing an unconfirmed letter creates another request. Retrying its exact saved contents never does. */
export function workspaceRequestId(nonce: string, body: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([nonce, body]))))
}

import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { sha256 } from '../../../shared/hashing/sha256'
import { bytesToHex } from '../../../shared/hashing/orca-hook-content-hash'
import type { Editor, JSONContent } from '@tiptap/react'
import { promptLeafString } from '@/components/native-chat/composer/editor/native-chat-prompt-document-text'
import type { NativeChatComposerInput } from '@/components/native-chat/composer/editor/native-chat-composer-input'

export const RECIPIENT_NODE = 'workspaceSessionRecipient'

export type WorkspaceRecipient = {
  kind: 'workspaceSession'
  label: string
  token: string
  recipientRef: string
  replyTo: string
  nonce: string
  deliveryNonce?: string
  requestId?: string
  submitted?: true
}

export function newWorkspaceRecipient(
  label: string,
  recipientRef: string,
  replyTo = ''
): WorkspaceRecipient {
  const nonce = createNonSecureContextUuid()
  return {
    kind: 'workspaceSession',
    label,
    token: `#${label}`,
    recipientRef,
    replyTo,
    nonce,
    deliveryNonce: nonce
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
          nonce: attribute('deliveryNonce') || attribute('nonce'),
          ...(attribute('deliveryNonce') && { deliveryNonce: attribute('deliveryNonce') }),
          ...(attribute('requestId') && { requestId: attribute('requestId') }),
          ...(node.attrs?.submitted === true && { submitted: true })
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

/** Earlier recipient nodes used this body-bound key before persisting the request identity. */
export function workspaceRequestId(nonce: string, body: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([nonce, body]))))
}

export function updateWorkspaceMentionRequest(
  editor: Editor,
  nonce: string,
  requestId: string | null,
  submitted: boolean
): boolean {
  const { tr } = editor.state
  tr.doc.descendants((node, at) => {
    if (
      node.type.name === RECIPIENT_NODE &&
      (node.attrs.deliveryNonce || node.attrs.nonce) === nonce
    ) {
      const nextNonce = requestId ? nonce : createNonSecureContextUuid()
      // Older clients must reselect before sending a draft whose original request can still arrive.
      tr.setNodeMarkup(at, undefined, {
        ...node.attrs,
        nonce: requestId ? '' : nextNonce,
        deliveryNonce: nextNonce,
        requestId: requestId ?? '',
        submitted
      })
    }
  })
  if (!tr.docChanged) {
    return false
  }
  editor.view.dispatch(tr.setMeta(RECIPIENT_NODE, true).setMeta('addToHistory', false))
  return true
}

/** Adds in place, since the composer input's value and selection are accessors a copy would freeze. */
export function withWorkspaceMentionInput(
  editor: Editor,
  input: NativeChatComposerInput
): NativeChatComposerInput {
  input.readDocument = () => editor.getJSON()
  input.updateMentionRequest = (nonce, requestId, submitted) =>
    updateWorkspaceMentionRequest(editor, nonce, requestId, submitted)
  return input
}

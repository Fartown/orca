import { Plugin } from '@tiptap/pm/state'
import { Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Hash, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatPromptPill } from '@/components/native-chat/composer/editor/NativeChatPromptPill'
import { RECIPIENT_NODE } from './recipient-document'

function RecipientPill({ node, selected, deleteNode }: NodeViewProps) {
  const t = useTranslate()
  const name = String(node.attrs.label)
  return (
    <NodeViewWrapper as="span" className="inline" contentEditable={false}>
      <NativeChatPromptPill
        icon={Hash}
        label={name}
        selected={selected}
        trailing={
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={deleteNode}
            className="rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('workspaceMentions.remove', 'Remove {{name}}', { name })}
          >
            <X className="size-3" />
          </button>
        }
      />
    </NodeViewWrapper>
  )
}

export const WorkspaceRecipientPill = Node.create({
  name: RECIPIENT_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    kind: { default: 'workspaceSession' },
    token: { default: '' },
    label: { default: '' },
    nonce: { default: '' },
    deliveryNonce: { default: '' },
    requestId: { default: '' },
    submitted: { default: false },
    recipientRef: { default: '' },
    replyTo: { default: '' }
  }),
  // Editing, including undo or a same-text rewrite, makes the saved submit snapshot obsolete.
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, _previous, state) {
          if (
            !transactions.some(
              (tr) => tr.docChanged && !tr.getMeta(RECIPIENT_NODE) && !tr.getMeta('preventUpdate')
            )
          ) {
            return null
          }
          const tr = state.tr
          state.doc.descendants((node, at) => {
            if (node.type.name === RECIPIENT_NODE && node.attrs.submitted === true) {
              tr.setNodeAttribute(at, 'submitted', false)
            }
          })
          return tr.docChanged
            ? tr.setMeta(RECIPIENT_NODE, true).setMeta('addToHistory', false)
            : null
        }
      })
    ]
  },
  addNodeView: () => ReactNodeViewRenderer(RecipientPill),
  renderText: ({ node }) => String(node.attrs.token),
  renderHTML: ({ node }) => ['span', {}, String(node.attrs.token)]
})

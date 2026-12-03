import { Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { AtSign, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatPromptPill } from '@/components/native-chat/composer/editor/NativeChatPromptPill'
import { RECIPIENT_NODE } from './recipient-document'

function RecipientPill({ node, selected, deleteNode }: NodeViewProps) {
  const t = useTranslate()
  const name = String(node.attrs.label)
  return (
    <NodeViewWrapper as="span" className="inline" contentEditable={false}>
      <NativeChatPromptPill
        icon={AtSign}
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
    recipientRef: { default: '' },
    replyTo: { default: '' }
  }),
  addNodeView: () => ReactNodeViewRenderer(RecipientPill),
  renderText: ({ node }) => String(node.attrs.token),
  renderHTML: ({ node }) => ['span', {}, String(node.attrs.token)]
})

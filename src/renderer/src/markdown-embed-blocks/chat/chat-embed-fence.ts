import { useContext, useMemo } from 'react'
import type { Element } from 'hast'
import type { PluggableList } from 'unified'
import { withChatEmbedTags } from '../../../../shared/markdown-embed-blocks/chat-embed-tags'
import { markdownDiagramEmbedFence } from '../diagram-embed-fence'
import { markdownEmbedFence, type MarkdownEmbedFence } from '../embed-fence'
import { EmbedSurfaceContext, showsEmbeds } from '../embed-surface'

/** The plugins of a message, reading embed tags where those can be shown. */
export function useEmbedTagPlugins(plugins: PluggableList, growing: boolean): PluggableList {
  const shown = showsEmbeds(useContext(EmbedSurfaceContext))
  return useMemo(
    () => (shown ? withChatEmbedTags(plugins, growing) : plugins),
    [growing, plugins, shown]
  )
}

/** What a fence is shown as: any embed block in a chat, and only drawings in a comment. */
export function useEmbedFence(pre: Element | undefined): MarkdownEmbedFence | null {
  return showsEmbeds(useContext(EmbedSurfaceContext))
    ? markdownEmbedFence(pre)
    : markdownDiagramEmbedFence(pre)
}

import type { PluggableList } from 'unified'
import { remarkEmbedTags, remarkEmbedTagsInHtml } from './remark-embed-tags'

/** The plugins of a chat, made to read embed tags too. The last tag may still be on its way. */
export const withChatEmbedTags = (plugins: PluggableList): PluggableList => [
  remarkEmbedTagsInHtml,
  ...plugins,
  [remarkEmbedTags, { takesRest: true }]
]

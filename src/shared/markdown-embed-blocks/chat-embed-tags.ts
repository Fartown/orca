import type { PluggableList } from 'unified'
import { remarkEmbedTags, remarkEmbedTagsInHtml } from './remark-embed-tags'

/** The plugins of a chat, made to read embed tags too. A `growing` one can still get the end of a callout. */
export const withChatEmbedTags = (plugins: PluggableList, growing = false): PluggableList => [
  remarkEmbedTagsInHtml,
  ...plugins,
  [remarkEmbedTags, { takesRest: true, growing }]
]

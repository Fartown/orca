import { createLucideIcon } from 'lucide-react'

/** A round bubble: two digits fit in it, see `CommentCount`. */
export const COMMENT_BUBBLE = 'M7.9 20A9 9 0 1 0 4 16.1L2.6 20.6a.65.65 0 0 0 .8.8Z'

export const CommentIcon = createLucideIcon('comment', [
  ['path', { d: COMMENT_BUBBLE, key: 'bubble' }]
])

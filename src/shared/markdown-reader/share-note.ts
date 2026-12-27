import type { DiffComment } from '../file-review/diff-comment-types'

export const SHARE_NOTE_ID_PREFIX = 'share-comment-'

const BY_READER = /^(?:([^\n]+?) v|V)ia share link: /

/** A note that came from the share page says who wrote it in front of its text, which is what agents read. */
export function readShareNote({
  id,
  body
}: Pick<DiffComment, 'id' | 'body'>): { reader?: string; prefix: string; text: string } | null {
  const said = id.startsWith(SHARE_NOTE_ID_PREFIX) ? BY_READER.exec(body) : null
  return said && { reader: said[1], prefix: said[0], text: body.slice(said[0].length) }
}

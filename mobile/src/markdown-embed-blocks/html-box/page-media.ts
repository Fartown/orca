import { MEDIA_FILE_MIME_TYPES } from '../../../../src/shared/file-preview/media-mime-types'

/** A film or a sound the reader wants to play, which the frame of its page cannot. */
export type PageMedia = {
  kind: 'audio' | 'video'
  name: string
  /** Where it is on the web; null for one the page made itself, which comes along. */
  url: string | null
  file: { type: string; body: ArrayBuffer } | null
}

/** What a player is to take a file for: sites often send none of the names players know. */
export function mediaMimeType({ kind, url }: PageMedia, type: string): string {
  const said = type.split(';')[0].trim().toLowerCase()
  if (said.startsWith(`${kind}/`)) {
    return said
  }
  const extension = /\.\w+$/.exec(url ? new URL(url).pathname : '')?.[0].toLowerCase() ?? ''
  const known = MEDIA_FILE_MIME_TYPES[extension]
  return known?.startsWith(`${kind}/`) ? known : kind === 'video' ? 'video/mp4' : 'audio/mpeg'
}

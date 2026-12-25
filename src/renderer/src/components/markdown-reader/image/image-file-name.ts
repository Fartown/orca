const EXTENSIONS: Record<string, string> = {
  'image/svg+xml': 'svg',
  'image/jpeg': 'jpg',
  'image/x-icon': 'ico'
}

/** The name that an image has in the document, or one made of its description. */
export function imageFileName(
  source: string | undefined,
  title: string | undefined,
  mimeType: string
): string {
  const type = mimeType.split(';', 1)[0]!.trim().toLowerCase()
  const extension = EXTENSIONS[type] ?? /^image\/([a-z0-9]+)$/.exec(type)?.[1]
  const path = source && !/^(?:data|blob):/i.test(source) ? source.split(/[?#]/, 1)[0]! : ''
  let named = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  try {
    named = decodeURIComponent(named)
  } catch {
    // A name with a lone % in it is used as it is written.
  }
  const name = (named || title?.trim() || 'image').replaceAll(/[\\/:*?"<>|\p{Cc}]/gu, '-')
  return /\.[a-z0-9]{2,5}$/i.test(name) || !extension ? name : `${name}.${extension}`
}

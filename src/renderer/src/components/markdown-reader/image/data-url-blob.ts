/** What a `data:` address holds: a shared page may not fetch one. Null for any other address. */
export function dataUrlBlob(src: string): Blob | null {
  const parts = /^data:([^,]*),(.*)$/is.exec(src)
  if (!parts) {
    return null
  }
  const [, about = '', data = ''] = parts
  const type = about.replace(/;base64$/i, '')
  const text = decodeURIComponent(data)
  return about === type
    ? new Blob([text], { type })
    : new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], { type })
}

/** The whole address of something on the web; null for whatever else a page may name. */
export function webAddress(address: string, base?: string): string | null {
  try {
    const url = new URL(address, base)
    return /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

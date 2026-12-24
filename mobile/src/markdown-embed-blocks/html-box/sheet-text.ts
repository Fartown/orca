import type { PageFile } from './page-files'

const IMPORTS_DEEP = 5
/** What may stand before the imports of a style sheet. */
const BEFORE_IMPORTS = /^(?:\s+|\/\*[^]*?\*\/|<!--|-->|@charset[^;]*;|@layer[^{;]*;)*/i
const IMPORT =
  /^@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)|"([^"]*)"|'([^']*)')([^;]*);?/i
const ADDRESS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/gi

export function webAddress(address: string, base?: string): string | null {
  try {
    const url = new URL(address, base)
    return /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/** The rules under the conditions an import puts on them. */
function under(conditions: string, rules: string): string {
  const layer = /^layer(?:\(([^)]*)\))?(?=\s|$)/i.exec(conditions)
  let left = conditions.slice(layer?.[0].length ?? 0).trim()
  const supports = /^supports(\((?:[^()]|\([^()]*\))*\))/i.exec(left)
  left = left.slice(supports?.[0].length ?? 0).trim()
  const inMedia = left ? `@media ${left}{${rules}}` : rules
  const inSupports = supports ? `@supports ${supports[1]}{${inMedia}}` : inMedia
  return layer ? `@layer ${layer[1] ?? ''}{${inSupports}}` : inSupports
}

/** A style sheet that stands on its own: what it imports is in it, and every address is whole. */
export async function wholeSheet(
  text: string,
  base: string | undefined,
  file: (url: string) => Promise<PageFile>,
  above: readonly string[] = []
): Promise<string> {
  let before = ''
  let rest = text
  for (;;) {
    const lead = BEFORE_IMPORTS.exec(rest)?.[0] ?? ''
    const match = IMPORT.exec(rest.slice(lead.length))
    if (!match) {
      break
    }
    const [statement, ...groups] = match
    const conditions = groups.pop() ?? ''
    const url = webAddress(groups.find((group) => group !== undefined) ?? '', base)
    before += lead
    rest = rest.slice(lead.length + statement.length)
    if (url === null || above.includes(url) || above.length >= IMPORTS_DEEP) {
      continue
    }
    const sheet = await file(url).catch(() => null)
    if (sheet && sheet.status < 400) {
      const imported = new TextDecoder().decode(sheet.body)
      before += under(
        conditions.trim(),
        await wholeSheet(imported, sheet.url, file, [...above, url])
      )
    }
  }
  const own = rest.replace(ADDRESS, (written: string, ...groups: (string | undefined)[]) => {
    const address = groups[0] ?? groups[1] ?? groups[2] ?? ''
    const url = /^(?:#|[a-z][a-z\d+.-]*:)/i.test(address) ? null : webAddress(address, base)
    return url ? `url("${url}")` : written
  })
  return before + own
}

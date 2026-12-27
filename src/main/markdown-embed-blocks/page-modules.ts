import { parse } from 'es-module-lexer'
import type { PageModules } from '../../shared/markdown-embed-blocks/page-file-reply'
import { webAddress } from '../../shared/markdown-embed-blocks/web-address'
import type { LinkPreviewResource } from '../link-preview/link-preview-page-fetch'

const MODULES_MAX = 400
const CODE_MAX = 24 * 1024 * 1024
const FETCHES_AT_ONCE = 12
/** Any other specifier is a name, and an import map says where it leads. */
const IS_ADDRESS = /^(?:\.{0,2}\/|[a-z][a-z\d+.-]*:)/i

type Imports = Readonly<Record<string, string>>

/** An import map with whole addresses in it: they start from the page, whatever module uses them. */
function wholeImports(imports: Imports, base: string | undefined): Imports {
  const whole = (text: string): string | null =>
    IS_ADDRESS.test(text) ? webAddress(text, base) : null
  return Object.fromEntries(
    Object.entries(imports).flatMap(([name, target]) => {
      const key = IS_ADDRESS.test(name) ? whole(name) : name
      const address = whole(target)
      return key !== null && address !== null ? [[key, address]] : []
    })
  )
}

/** Where an import leads, by the rules of an import map without scopes. */
function resolveImport(
  specifier: string,
  base: string | undefined,
  imports: Imports
): string | null {
  const isAddress = IS_ADDRESS.test(specifier)
  const name = isAddress ? webAddress(specifier, base) : specifier
  if (name === null) {
    return null
  }
  if (Object.hasOwn(imports, name)) {
    return imports[name]
  }
  const folder = Object.keys(imports)
    .filter((key) => key.endsWith('/') && name.startsWith(key))
    .sort((one, other) => other.length - one.length)[0]
  if (folder !== undefined) {
    return webAddress(name.slice(folder.length), imports[folder])
  }
  return isAddress ? name : null
}

/** The code with whole addresses where it imports from, and what those are. */
export function withWholeAddresses(
  code: string,
  base: string | undefined,
  imports: Imports
): { code: string; imported: string[] } {
  const imported: string[] = []
  let entries: ReturnType<typeof parse>[0]
  try {
    entries = parse(code)[0]
  } catch {
    return { code, imported }
  }
  let written = ''
  let at = 0
  const put = (from: number, to: number, text: string): void => {
    written += code.slice(at, from) + text
    at = to
  }
  for (const entry of entries) {
    if (entry.start < at) {
      continue
    }
    if (entry.type === 'import-meta') {
      if (base !== undefined && code.startsWith('.url', entry.end)) {
        put(entry.start, entry.end + '.url'.length, JSON.stringify(base))
      }
      continue
    }
    if (entry.specifier === undefined || (entry.type === 'dynamic' && entry.glob)) {
      continue
    }
    const address = resolveImport(entry.specifier, base, imports)?.replaceAll("'", '%27')
    if (address) {
      imported.push(address)
      const quoted = /['"`]/.test(code[entry.start])
      put(entry.start, entry.end, quoted ? JSON.stringify(address) : address)
    }
  }
  return { code: written + code.slice(at), imported }
}

/**
 * Everything the modules of a page import, until there is more of it than a page may have, or
 * `signal` ends it. Without `isWhole`, some of it is left out.
 */
export async function gatherPageModules(
  page: {
    base?: string
    entries: readonly string[]
    sources: readonly string[]
    imports: Imports
  },
  fetchFile: (url: string, signal: AbortSignal) => Promise<LinkPreviewResource | null>,
  signal: AbortSignal
): Promise<PageModules & { isWhole: boolean }> {
  const imports = wholeImports(page.imports, page.base)
  const modules: PageModules['modules'] = []
  const seen = new Set<string>()
  const waiting: string[] = []
  const full = new AbortController()
  const over = AbortSignal.any([signal, full.signal])
  let size = 0
  let isWhole = true
  const want = (url: string): void => {
    if (seen.has(url)) {
      return
    }
    if (seen.size === MODULES_MAX) {
      isWhole = false
      return
    }
    seen.add(url)
    waiting.push(url)
  }
  const sources = page.sources.map((source) => {
    const { code, imported } = withWholeAddresses(source, page.base, imports)
    imported.forEach(want)
    return code
  })
  page.entries.forEach(want)

  const running = new Set<Promise<void>>()
  const load = async (url: string): Promise<void> => {
    const file = await fetchFile(url, over)
    if (full.signal.aborted) {
      return
    }
    if (!file || file.status >= 300 || file.mimeType === 'text/html') {
      isWhole = false
      return
    }
    size += file.body.length
    if (size > CODE_MAX) {
      isWhole = false
      full.abort()
      return
    }
    const { code, imported } = withWholeAddresses(
      file.body.toString('utf8'),
      file.url.href,
      imports
    )
    modules.push({ url, code })
    imported.forEach(want)
  }
  for (;;) {
    while (waiting.length > 0 && running.size < FETCHES_AT_ONCE && !over.aborted) {
      const task = load(waiting.shift()!).finally(() => running.delete(task))
      running.add(task)
    }
    if (running.size === 0) {
      return { sources, modules, isWhole: isWhole && !signal.aborted }
    }
    await Promise.race(running)
  }
}

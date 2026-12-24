import { parse } from 'es-module-lexer'
import type { PageModules } from '../../shared/markdown-embed-blocks/page-file-reply'
import type { LinkPreviewResource } from '../link-preview/link-preview-page-fetch'

const MODULES_MAX = 400
const CODE_MAX = 24 * 1024 * 1024
const FETCHES_AT_ONCE = 12

type Imports = Readonly<Record<string, string>>

function addressOf(text: string, base?: string): string | null {
  try {
    const url = new URL(text, base)
    return /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/** Where an import leads, by the rules of an import map without scopes. */
function resolveImport(
  specifier: string,
  base: string | undefined,
  imports: Imports
): string | null {
  const isAddress = /^(?:\.{0,2}\/|[a-z][a-z\d+.-]*:)/i.test(specifier)
  const name = isAddress ? addressOf(specifier, base) : specifier
  if (name === null) {
    return null
  }
  if (Object.hasOwn(imports, name)) {
    return addressOf(imports[name], base)
  }
  const folder = Object.keys(imports)
    .filter((key) => key.endsWith('/') && name.startsWith(key))
    .sort((one, other) => other.length - one.length)[0]
  if (folder !== undefined) {
    return addressOf(imports[folder] + name.slice(folder.length), base)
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

/** Everything the modules of a page import. A module that cannot be had is left out. */
export async function gatherPageModules(
  page: { entries: readonly string[]; sources: readonly string[]; imports: Imports },
  fetchFile: (url: string) => Promise<LinkPreviewResource | null>
): Promise<PageModules> {
  const modules: PageModules['modules'] = []
  const seen = new Set<string>()
  const waiting: string[] = []
  let size = 0
  const want = (url: string): void => {
    if (!seen.has(url) && seen.size < MODULES_MAX) {
      seen.add(url)
      waiting.push(url)
    }
  }
  const sources = page.sources.map((source) => {
    const { code, imported } = withWholeAddresses(source, undefined, page.imports)
    imported.forEach(want)
    return code
  })
  page.entries.forEach(want)

  const running = new Set<Promise<void>>()
  const load = async (url: string): Promise<void> => {
    const file = await fetchFile(url)
    if (!file || file.status >= 300 || file.mimeType === 'text/html') {
      return
    }
    size += file.body.length
    if (size > CODE_MAX) {
      return
    }
    const { code, imported } = withWholeAddresses(
      file.body.toString('utf8'),
      file.url.href,
      page.imports
    )
    modules.push({ url, code })
    imported.forEach(want)
  }
  while (waiting.length > 0 || running.size > 0) {
    while (waiting.length > 0 && running.size < FETCHES_AT_ONCE) {
      const task = load(waiting.shift()!).finally(() => running.delete(task))
      running.add(task)
    }
    await Promise.race(running)
  }
  return { sources, modules }
}

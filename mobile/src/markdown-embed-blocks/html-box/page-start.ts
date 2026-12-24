import { strToU8 } from 'fflate'
import { webAddress } from '../../../../src/shared/markdown-embed-blocks/web-address'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import type { PageFiles, PageModuleNames } from './page-files'
import { wholeSheet } from './sheet-text'

const RUNS = /^$|javascript|ecmascript/i
const IMPORTS_LATER = /\bimport\s*\(/

function dataAddress(type: string, body: Uint8Array): string {
  return `data:${type};base64,${encodeBase64Bytes(body)}`
}

/** Gives an element the file itself for the address of it, which stays readable to the page. */
function putFile(element: Element, name: string, address: string, data: string): void {
  element.setAttribute(`data-orca-${name}`, address)
  element.setAttribute(name, data)
  element.removeAttribute('integrity')
  element.removeAttribute('crossorigin')
}

function readImportMap(element: Element): Record<string, string> {
  try {
    const { imports }: { imports?: unknown } = JSON.parse(element.textContent)
    const entries = Object.entries(imports ?? {})
    return Object.fromEntries(entries.filter(([, address]) => typeof address === 'string'))
  } catch {
    return {}
  }
}

async function bringModules(page: Document, base: string | undefined, files: PageFiles) {
  const scripts = Array.from(page.querySelectorAll('script'))
  const linked = scripts.flatMap((script) => {
    const address = webAddress(script.getAttribute('src') ?? '', base)
    return script.type === 'module' && address ? [{ script, address }] : []
  })
  const written = scripts.filter(
    (script) =>
      !script.hasAttribute('src') &&
      (script.type === 'module' ||
        (RUNS.test(script.type) && IMPORTS_LATER.test(script.textContent)))
  )
  if (linked.length === 0 && written.length === 0) {
    return
  }
  const maps = scripts.filter((script) => script.type === 'importmap')
  const names: PageModuleNames = {
    base,
    entries: linked.map(({ address }) => address),
    sources: written.map((script) => script.textContent),
    imports: Object.assign({}, ...maps.map(readImportMap))
  }
  const { sources, modules } = await files.modules(names)
  const code = new Map(
    modules.map((module) => [module.url, dataAddress('text/javascript', strToU8(module.code))])
  )
  written.forEach((script, index) => {
    script.textContent = sources[index] ?? script.textContent
  })
  for (const { script, address } of linked) {
    const data = code.get(address)
    if (data) {
      putFile(script, 'src', address, data)
    }
  }
  // Whole addresses are all that is left in the code; a page may still import by its own names.
  const named = Object.entries(names.imports).flatMap(([name, address]) => {
    const data = code.get(webAddress(address, base) ?? '')
    return data ? [[name, data]] : []
  })
  const map = page.createElement('script')
  map.type = 'importmap'
  map.textContent = JSON.stringify({ imports: Object.fromEntries([...code, ...named]) })
  maps.forEach((element) => element.remove())
  page.head.prepend(map)
}

/**
 * The page with the scripts and style sheets it starts with in it, for a frame that can load none.
 * What cannot be brought keeps its address, and fails the way it does without a network.
 */
export async function withStartingFiles(written: Document, files: PageFiles): Promise<Document> {
  const page = written.cloneNode(true)
  if (!(page instanceof Document)) {
    return written
  }
  const start = page.querySelector('base[href]')?.getAttribute('href')
  const base = webAddress(start ?? '') ?? undefined
  // A policy of the page's own would refuse the files in their new form.
  page.querySelectorAll('meta[http-equiv="content-security-policy" i]').forEach((policy) => {
    policy.remove()
  })
  const scripts = Array.from(page.querySelectorAll('script[src]'), async (script) => {
    const address = webAddress(script.getAttribute('src') ?? '', base)
    if (address && RUNS.test(script.getAttribute('type') ?? '')) {
      const { status, type, body } = await files.file(address)
      if (status < 400) {
        const charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? 'utf-8'
        putFile(script, 'src', address, dataAddress(`text/javascript;charset=${charset}`, body))
      }
    }
  })
  const links = Array.from(page.querySelectorAll('link[rel~="stylesheet" i]'), async (link) => {
    const address = webAddress(link.getAttribute('href') ?? '', base)
    if (address) {
      const { status, type, body } = await files.style(address)
      if (status < 400) {
        putFile(link, 'href', address, dataAddress(type, body))
      }
    }
  })
  const styles = Array.from(page.querySelectorAll('style'), async (style) => {
    if (style.textContent.includes('@import')) {
      style.textContent = (await wholeSheet(style.textContent, base, files.file)).text
    }
  })
  await Promise.allSettled([...scripts, ...links, ...styles, bringModules(page, base, files)])
  return page
}

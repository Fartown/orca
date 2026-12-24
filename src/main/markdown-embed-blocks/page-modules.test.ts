import { describe, expect, it } from 'vitest'
import type { LinkPreviewResource } from '../link-preview/link-preview-page-fetch'
import { gatherPageModules } from './page-modules'

const scriptAt = (url: string, body: Buffer): LinkPreviewResource => ({
  url: new URL(url),
  status: 200,
  mimeType: 'text/javascript',
  contentType: 'text/javascript',
  headers: {},
  body
})
const never = new AbortController().signal

const WEB: Record<string, string> = {
  'https://cdn.test/lib@1': `export * from '/lib@1/a.js'; export const here = import.meta.url`,
  'https://cdn.test/lib@1/a.js': `import {b} from "./b.js"; import p from "peer"; export const a = () => b`,
  'https://cdn.test/lib@1/b.js': `import {a} from "./a.js"; export const b = () => a; import(\`./\${a}.js\`)`,
  'https://cdn.test/peer.js': `export default "import './not-one.js'"`,
  'https://cdn.test/kit/tools/x.js': `export const x = 1`
}

describe('gatherPageModules', () => {
  it('writes whole addresses into everything a page imports, circles and import maps included', async () => {
    const asked: string[] = []
    const { sources, modules, isWhole } = await gatherPageModules(
      {
        entries: ['https://cdn.test/gone.js'],
        sources: [
          `import { a } from "lib"; const kit = await import('kit/x.js'); import './own.js'`
        ],
        imports: {
          lib: 'https://cdn.test/lib@1',
          peer: 'https://cdn.test/peer.js',
          'kit/': 'https://cdn.test/kit/tools/'
        }
      },
      async (url) => {
        asked.push(url)
        const code = WEB[url]
        return code === undefined ? null : scriptAt(url, Buffer.from(code))
      },
      never
    )

    expect(sources).toEqual([
      `import { a } from "https://cdn.test/lib@1"; const kit = await import("https://cdn.test/kit/tools/x.js"); import './own.js'`
    ])
    expect(Object.fromEntries(modules.map(({ url, code }) => [url, code]))).toEqual({
      'https://cdn.test/lib@1': `export * from 'https://cdn.test/lib@1/a.js'; export const here = "https://cdn.test/lib@1"`,
      'https://cdn.test/lib@1/a.js': `import {b} from "https://cdn.test/lib@1/b.js"; import p from "https://cdn.test/peer.js"; export const a = () => b`,
      'https://cdn.test/lib@1/b.js': `import {a} from "https://cdn.test/lib@1/a.js"; export const b = () => a; import(\`./\${a}.js\`)`,
      'https://cdn.test/peer.js': `export default "import './not-one.js'"`,
      'https://cdn.test/kit/tools/x.js': `export const x = 1`
    })
    expect(asked.toSorted()).toEqual([...Object.keys(WEB), 'https://cdn.test/gone.js'].toSorted())
    expect(isWhole).toBe(false)
  })

  it('starts the addresses in a page and in its import map from where the page says', async () => {
    const { sources, modules } = await gatherPageModules(
      {
        base: 'https://site.test/app/index.html',
        entries: [],
        sources: [`import './main.js'; import 'kit/x.js'; export const here = import.meta.url`],
        imports: { 'kit/': './kit/', './old.js': '/new.js' }
      },
      async (url) =>
        scriptAt(
          url,
          Buffer.from(url.endsWith('main.js') ? `import 'kit/y.js'; import './old.js'` : '')
        ),
      never
    )
    expect(sources).toEqual([
      `import 'https://site.test/app/main.js'; import 'https://site.test/app/kit/x.js'; export const here = "https://site.test/app/index.html"`
    ])
    expect(modules.find(({ url }) => url.endsWith('main.js'))?.code).toBe(
      `import 'https://site.test/app/kit/y.js'; import 'https://site.test/new.js'`
    )
  })

  it('asks for nothing more once its time is up, and says that some may be missing', async () => {
    const asked: string[] = []
    const time = new AbortController()
    const { modules, isWhole } = await gatherPageModules(
      {
        entries: Array.from({ length: 30 }, (_, index) => `https://slow.test/${index}.js`),
        sources: [],
        imports: {}
      },
      async (url, signal) => {
        asked.push(url)
        if (url.endsWith('/0.js')) {
          return scriptAt(url, Buffer.from(''))
        }
        queueMicrotask(() => time.abort())
        await new Promise((resolve) => signal.addEventListener('abort', resolve))
        return null
      },
      time.signal
    )
    expect(modules).toEqual([{ url: 'https://slow.test/0.js', code: '' }])
    expect(isWhole).toBe(false)
    expect(asked.length).toBeLessThan(14)
  })

  it('asks for nothing more once there is too much of it, lets go of what is on its way, and says so', async () => {
    const asked: AbortSignal[] = []
    const { modules, isWhole } = await gatherPageModules(
      {
        entries: Array.from({ length: 30 }, (_, index) => `https://large.test/${index}.js`),
        sources: [],
        imports: {}
      },
      async (url, signal) => {
        asked.push(signal)
        return scriptAt(url, Buffer.alloc(10 * 1024 * 1024, ' '))
      },
      never
    )
    expect(modules).toHaveLength(2)
    expect(isWhole).toBe(false)
    expect(asked.length).toBeLessThan(14)
    expect(asked[0]?.aborted).toBe(true)
  })

  it('says that some are missing when a page imports more of them than it may have', async () => {
    const gather = (count: number) =>
      gatherPageModules(
        {
          entries: [],
          sources: Array.from(
            { length: count },
            (_, index) => `import 'https://many.test/${index}.js'`
          ),
          imports: {}
        },
        async (url) => scriptAt(url, Buffer.from('')),
        never
      )
    expect(await gather(400)).toMatchObject({ isWhole: true, modules: { length: 400 } })
    expect(await gather(401)).toMatchObject({ isWhole: false, modules: { length: 400 } })
  })
})

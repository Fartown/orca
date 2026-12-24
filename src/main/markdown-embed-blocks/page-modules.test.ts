import { describe, expect, it } from 'vitest'
import { gatherPageModules } from './page-modules'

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
    const { sources, modules } = await gatherPageModules(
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
        return code === undefined
          ? null
          : {
              url: new URL(url),
              status: 200,
              mimeType: 'text/javascript',
              contentType: 'text/javascript',
              body: Buffer.from(code)
            }
      }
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
  })
})

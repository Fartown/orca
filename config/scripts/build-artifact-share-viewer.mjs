#!/usr/bin/env node
/**
 * Bundles the page script local network share links load to render Markdown.
 *
 * Same shape as build-goal-driver.mjs: a self-contained bundle resolved from out/ in dev and
 * from extraResources when packaged. The Orca app serves these files; readers never need Orca.
 */
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { compile } from 'tailwindcss'
import { HTML_BOX_FRAME_PAGE } from '../../src/shared/markdown-embed-blocks/html-box-frame.ts'

const ROOT = join(import.meta.dirname, '..', '..')
const RENDERER_SRC = join(ROOT, 'src', 'renderer', 'src')
const ASSETS_DIR = join(RENDERER_SRC, 'assets')
const VIEWER_DIR = join(RENDERER_SRC, 'components', 'self-hosted-artifacts', 'share-viewer')
const OUT_DIR =
  process.env.ORCA_ARTIFACT_SHARE_VIEWER_OUT_DIR ?? join(ROOT, 'out', 'artifact-share-viewer')
const APP_STYLES_MODULE = 'orca-share-viewer-app-styles.css'
const EMBED_BLOCKS_DIR = join(RENDERER_SRC, 'markdown-embed-blocks')
const require = createRequire(import.meta.url)

/** How the page uses each sheet main.css imports; a new import fails the build until classified. */
const MAIN_CSS_IMPORT_ROLES = {
  tailwindcss: 'tailwind',
  './text-shimmer.css': 'tailwind',
  'katex/dist/katex.min.css': 'plain',
  './markdown-preview.css': 'plain',
  '../../../shared/styles/scrollbar-sleek.css': 'plain',
  'tw-animate-css': 'skip',
  '@xterm/xterm/css/xterm.css': 'skip',
  './rich-markdown-editor.css': 'plain',
  './terminal.css': 'skip',
  './mobile-page.css': 'skip'
}

// Why: the browser fetches this 1 MB symbol font only for Nerd Font glyphs; never inline it.
const LAZY_FONT_PATTERN = /SymbolsNerdFontMono-Regular\.woff2$/

/**
 * App modules the page reuses import a few app-only modules; each is swapped for a stand-in that
 * carries just what those importers use. Any other importer fails the build instead of shipping a
 * stand-in it was never checked against.
 */
const VIEWER_STAND_INS = [
  {
    specifiers: ['@/store', '@/store/index', '@/store/use-app-store-keys', '@/store/actions'],
    file: 'viewer-store-shim.ts',
    importers: [
      'components/editor/document-images/PanZoomImageDialog.tsx',
      'components/editor/viewer-viewport/use-image-preview-close-shortcut.ts'
    ]
  },
  {
    specifiers: ['@/components/floating-terminal/workspace/floating-workspace-terminal-actions'],
    file: 'viewer-floating-panel-shim.ts',
    importers: ['components/editor/viewer-viewport/viewer-zoom-request.ts']
  },
  {
    specifiers: ['@/lib/browser/navigation/app-http-link-open'],
    file: 'viewer-app-link-shim.ts',
    importers: [
      'components/diff-comments/DiffCommentCard.tsx',
      'markdown-embed-blocks/html-box-run.ts',
      'markdown-embed-blocks/board/use-board-clicks.ts'
    ]
  }
]

/**
 * Parts of the page in a file of their own beside the page script, fetched by the first document
 * that needs them: the name `importShareViewerFile` loads it by, and the module it holds.
 */
const LAZY_FILES = {
  board: 'board/Board.tsx',
  'html-box': 'HtmlBoxEmbedBlock.tsx'
}

/** What the app imports when a document needs it: the entry point, by the file it becomes here. */
const LAZY_IMPORTS = {
  diagrams: 'pele/lazy',
  math: 'katex',
  'html-lines': join(ROOT, 'src/shared/self-hosted-artifacts/html-source-lines.ts')
}
const LAZY_IMPORT_NAMES = [
  [/^pele\/lazy$/, 'diagrams'],
  [/^katex$/, 'math'],
  [/\/html-source-lines$/, 'html-lines']
]
/** Fetched by its address, for the first document with code in it. */
const HIGHLIGHTER = 'highlights'
const HIGHLIGHTER_SOURCE = createRequire(import.meta.url).resolve(
  '@pierre/highlights/highlights.wasm'
)

/** What the page script lends those files, so React and the app's own parts ship once. */
const LENT_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'sonner',
  '@/components/self-hosted-artifacts/share-viewer/reader/share-history',
  '@/components/ui/button',
  '@/components/ui/LoadingSpinner',
  '@/components/ui/portal-container-context',
  '@/components/ui/tooltip',
  '@/i18n/use-translate',
  '@/lib/class-names',
  '@/markdown-embed-blocks/embed-surface',
  '@/markdown-embed-blocks/use-printing'
]
const LENT_MODULES_GLOBAL = '__orcaShareViewerModules'

/** A reader on a phone loads all of it; one import of the app's store or locales is many times this. */
const MAX_SCRIPT_BYTES = 2_000_000

/** App rules the page depends on; upstream moving a sheet out of the bundle fails the build instead of unstyling the page. */
const REQUIRED_STYLE_RULES = [
  /\.orca-diff-comment-card\{/,
  /\.markdown-preview\{/,
  /\.share-panel\{/,
  /\.katex\{/
]

/** Plain sheets stay esbuild imports so their url() fonts resolve from their own directories. */
function splitMainCssImports(mainCss) {
  const plainImports = []
  const tailwindCss = mainCss.replace(/^@import '([^']+)';\r?\n/gm, (statement, specifier) => {
    const role = MAIN_CSS_IMPORT_ROLES[specifier]
    if (!role) {
      throw new Error(`main.css imports '${specifier}'; classify it in MAIN_CSS_IMPORT_ROLES`)
    }
    if (role === 'plain') {
      plainImports.push(specifier)
    }
    return role === 'tailwind' ? statement : ''
  })
  return { tailwindCss, plainImports }
}

const LOCALES_DIR = join(RENDERER_SRC, 'i18n', 'locales')
const TRANSLATE_KEY = /\b(?:translate|t)\(\s*['"]([^'"]+)['"]/g

/** A message with a count has one entry for each of these that its language tells apart. */
const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other']

function lookupMessage(catalog, key) {
  const nested = key.split('.').reduce((node, part) => node?.[part], catalog)
  return typeof nested === 'string'
    ? nested
    : typeof catalog[key] === 'string'
      ? catalog[key]
      : null
}

/** Per language, the catalog entries for the keys the page's modules translate; English stays inline. */
function collectViewerMessages(sources) {
  const keys = new Set()
  for (const source of sources) {
    for (const match of source.matchAll(TRANSLATE_KEY)) {
      keys.add(match[1])
    }
  }
  const messages = {}
  for (const file of readdirSync(LOCALES_DIR).filter((name) => name.endsWith('.json'))) {
    const language = file.slice(0, -'.json'.length)
    if (language === 'en') {
      continue
    }
    const catalog = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8'))
    const entries = [...keys].flatMap((key) =>
      ['', ...PLURAL_FORMS.map((form) => `_${form}`)].flatMap((form) => {
        const value = lookupMessage(catalog, key + form)
        return value === null ? [] : [[key + form, value]]
      })
    )
    messages[language] = Object.fromEntries(entries)
  }
  return messages
}

/** Over-collects on purpose: Tailwind drops tokens that are not utilities. A comma can be part of one. */
function collectClassCandidates(sources) {
  const candidates = new Set()
  for (const source of sources) {
    for (const token of source.split(/[\s'"`{};]+/)) {
      if (token) {
        candidates.add(token)
      }
    }
  }
  return candidates
}

async function loadStylesheet(id, base) {
  const path = id === 'tailwindcss' ? require.resolve('tailwindcss/index.css') : resolve(base, id)
  return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
}

/** The app's own stylesheet, with utilities generated only for classes the page's modules use. */
async function compileAppStyles(sourceFiles) {
  const { tailwindCss, plainImports } = splitMainCssImports(
    readFileSync(join(ASSETS_DIR, 'main.css'), 'utf8')
  )
  const compiler = await compile(tailwindCss, {
    base: ASSETS_DIR,
    loadStylesheet,
    loadModule: async (id) => {
      throw new Error(`main.css loads module '${id}', which the share page build does not support`)
    }
  })
  const candidates = collectClassCandidates(sourceFiles.map((file) => readFileSync(file, 'utf8')))
  return [
    ...plainImports.map((specifier) => `@import '${specifier}';`),
    compiler.build([...candidates])
  ].join('\n')
}

/** Names what files hold whose own names stay the same from one version to the next. */
function contentVersion(outDir, files) {
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(readFileSync(join(outDir, file)))
  }
  return hash.digest('hex').slice(0, 12)
}

/** The page script: the viewer, and the lent modules where the other files look for them. */
const viewerScript = () => ({
  contents: [
    ...LENT_MODULES.map((id, index) => `import * as lent${index} from ${JSON.stringify(id)}`),
    `import ${JSON.stringify(join(VIEWER_DIR, 'viewer-entry.tsx'))}`,
    `globalThis.${LENT_MODULES_GLOBAL} = {`,
    ...LENT_MODULES.map((id, index) => `  ${JSON.stringify(id)}: lent${index},`),
    '}'
  ].join('\n'),
  resolveDir: RENDERER_SRC
})

const borrowModulesPlugin = {
  name: 'orca-share-viewer-borrow-modules',
  setup(pluginBuild) {
    const namespace = 'orca-borrowed-modules'
    pluginBuild.onResolve({ filter: /.*/ }, ({ path }) =>
      LENT_MODULES.includes(path) ? { path, namespace } : undefined
    )
    pluginBuild.onLoad({ filter: /.*/, namespace }, ({ path }) => ({
      contents: `module.exports = globalThis.${LENT_MODULES_GLOBAL}[${JSON.stringify(path)}]`
    }))
  }
}

const sourceFilesOf = (metafile) =>
  Object.keys(metafile.inputs)
    .filter((input) => /\.[cm]?[jt]sx?$/.test(input) && !input.includes('node_modules'))
    .map((input) => resolve(ROOT, input))

/** The empty page html-box frames start from; it is served without the document's own policy. */
function writeHtmlBoxFramePage(outDir, portable) {
  const version = createHash('sha256').update(HTML_BOX_FRAME_PAGE).digest('hex').slice(0, 12)
  const file = portable ? 'html-box-frame.orcad.html' : `html-box-frame.${version}.html`
  writeFileSync(join(outDir, file), HTML_BOX_FRAME_PAGE)
  return portable ? `${file}?v=${version}` : file
}

function writeHighlighter(outDir, portable) {
  const version = contentVersion(dirname(HIGHLIGHTER_SOURCE), [basename(HIGHLIGHTER_SOURCE)])
  const file = `${HIGHLIGHTER}.${portable ? 'orcad' : version}.wasm`
  copyFileSync(HIGHLIGHTER_SOURCE, join(outDir, file))
  return portable ? `${file}?v=${version}` : file
}

/** What the page imports late comes from the file it became, beside the page script. */
function lazyImportsPlugin(addresses) {
  const namespace = 'orca-share-viewer-highlighter'
  return {
    name: 'orca-share-viewer-lazy-imports',
    setup(pluginBuild) {
      for (const [filter, name] of LAZY_IMPORT_NAMES) {
        pluginBuild.onResolve({ filter }, ({ kind }) =>
          kind === 'dynamic-import' ? { path: `./${addresses[name]}`, external: true } : undefined
        )
      }
      // Formulas are set while the text is drawn, which cannot wait: the page loads this before.
      pluginBuild.onResolve({ filter: /^katex$/ }, ({ kind }) =>
        kind === 'dynamic-import' ? undefined : { path: join(VIEWER_DIR, 'viewer-katex-shim.ts') }
      )
      pluginBuild.onResolve({ filter: /highlights\.wasm\?url$/ }, ({ path }) => ({
        path,
        namespace
      }))
      pluginBuild.onLoad({ filter: /.*/, namespace }, () => ({
        contents: `export default new URL(${JSON.stringify(addresses[HIGHLIGHTER] ?? '')}, document.currentScript.src).href`
      }))
      // Every language of its messages, of which the page shows none.
      pluginBuild.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, ({ importer }) =>
        /\/zod\/v4\//.test(importer.split('\\').join('/'))
          ? { path: 'none', namespace: 'orca-share-viewer-none' }
          : undefined
      )
      pluginBuild.onLoad({ filter: /.*/, namespace: 'orca-share-viewer-none' }, () => ({
        contents: 'export {}'
      }))
    }
  }
}

/** Builds the lazy files; their addresses go into the page script, their sources into its styles. */
async function buildLazyFiles(outDir, portable) {
  const result = await build({
    absWorkingDir: ROOT,
    entryPoints: {
      ...LAZY_IMPORTS,
      ...Object.fromEntries(
        Object.entries(LAZY_FILES).map(([name, module]) => [name, join(EMBED_BLOCKS_DIR, module)])
      )
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    minify: true,
    legalComments: 'none',
    outdir: outDir,
    entryNames: portable ? '[name].orcad' : '[name].[hash]',
    define: {
      'process.env.NODE_ENV': '"production"',
      __ORCA_SHARE_VIEWER_HTML_BOX_FRAME__: JSON.stringify(writeHtmlBoxFramePage(outDir, portable))
    },
    metafile: true,
    logLevel: 'warning',
    plugins: [borrowModulesPlugin, viewerResolvePlugin(async () => '')]
  })
  const addresses = { [HIGHLIGHTER]: writeHighlighter(outDir, portable) }
  for (const output of Object.keys(result.metafile.outputs)) {
    const file = basename(output)
    addresses[file.slice(0, file.indexOf('.'))] = portable
      ? `${file}?v=${contentVersion(outDir, [file])}`
      : file
  }
  return { addresses, sourceFiles: sourceFilesOf(result.metafile) }
}

function viewerResolvePlugin(appStyles) {
  return {
    name: 'orca-share-viewer-resolve',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@\/i18n\/i18n$/ }, () => ({
        path: join(VIEWER_DIR, 'viewer-i18n-shim.ts')
      }))
      // The page says things in one line of its own look, clear of its sheet and its panels.
      pluginBuild.onResolve({ filter: /^sonner$/ }, () => ({
        path: join(VIEWER_DIR, 'share-toast.tsx')
      }))
      // Why: these reach for the app's window or its bundler chunks, and the page has neither.
      pluginBuild.onResolve({ filter: /^\.\.?\/[\w-]+$/ }, (args) => {
        const standIn = `${resolve(args.resolveDir, args.path)}.share-viewer.ts`
        return dirname(standIn) === EMBED_BLOCKS_DIR && existsSync(standIn)
          ? { path: standIn }
          : undefined
      })
      // Why: these read the catalog through their sibling module, which would ship every locale.
      pluginBuild.onResolve({ filter: /^\.\/i18n$/ }, (args) =>
        /i18n\/(?:use-translate|relative-time-format)\.ts$/.test(
          args.importer.split('\\').join('/')
        )
          ? { path: join(VIEWER_DIR, 'viewer-i18n-shim.ts') }
          : undefined
      )
      for (const standIn of VIEWER_STAND_INS) {
        const alternatives = standIn.specifiers.map((specifier) =>
          specifier.replace(/[/.]/g, '\\$&')
        )
        const filter = new RegExp(`^(?:${alternatives.join('|')})$`)
        pluginBuild.onResolve({ filter }, (args) => {
          const importer = args.importer.split('\\').join('/')
          if (!standIn.importers.some((allowed) => importer.endsWith(allowed))) {
            throw new Error(
              `${args.importer} needs ${args.path}, which the share page does not ship`
            )
          }
          return { path: join(VIEWER_DIR, standIn.file) }
        })
      }
      pluginBuild.onResolve({ filter: /^@\// }, (args) =>
        pluginBuild.resolve(`./${args.path.slice(2)}`, {
          resolveDir: RENDERER_SRC,
          kind: args.kind
        })
      )
      pluginBuild.onResolve({ filter: LAZY_FONT_PATTERN }, (args) => ({
        path: args.path,
        external: true
      }))
      pluginBuild.onResolve(
        { filter: new RegExp(`^${APP_STYLES_MODULE.replace(/\./g, '\\.')}$`) },
        () => ({ path: APP_STYLES_MODULE, namespace: 'orca-share-viewer-app-styles' })
      )
      pluginBuild.onLoad({ filter: /.*/, namespace: 'orca-share-viewer-app-styles' }, async () => ({
        contents: await appStyles(),
        loader: 'css',
        resolveDir: ASSETS_DIR
      }))
    }
  }
}

function viewerBuildOptions(outDir, portable, appStyles, { messages = {}, lazyFiles = {} } = {}) {
  return {
    absWorkingDir: ROOT,
    stdin: viewerScript(),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    minify: true,
    legalComments: 'none',
    outdir: outDir,
    entryNames: portable ? 'viewer.orcad' : 'viewer.[hash]',
    assetNames: '[name].[hash]',
    loader: {
      '.woff': portable ? 'dataurl' : 'file',
      '.woff2': portable ? 'dataurl' : 'file',
      '.ttf': portable ? 'dataurl' : 'file'
    },
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.hot': 'undefined',
      __ORCA_SHARE_VIEWER_MESSAGES__: JSON.stringify(messages),
      __ORCA_SHARE_VIEWER_FILES__: JSON.stringify(lazyFiles)
    },
    metafile: true,
    logLevel: 'warning',
    plugins: [lazyImportsPlugin(lazyFiles), viewerResolvePlugin(appStyles)]
  }
}

/** First pass: the page's module graph, so utilities cover exactly the components it renders. */
async function collectViewerSourceFiles(outDir, portable) {
  const result = await build({
    ...viewerBuildOptions(outDir, portable, async () => ''),
    write: false
  })
  return sourceFilesOf(result.metafile)
}

export async function buildArtifactShareViewer(outDir = OUT_DIR, { portable = false } = {}) {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  const lazyFiles = await buildLazyFiles(outDir, portable)
  const sourceFiles = [
    ...new Set([...(await collectViewerSourceFiles(outDir, portable)), ...lazyFiles.sourceFiles])
  ]
  const result = await build(
    viewerBuildOptions(outDir, portable, () => compileAppStyles(sourceFiles), {
      messages: collectViewerMessages(sourceFiles.map((file) => readFileSync(file, 'utf8'))),
      lazyFiles: lazyFiles.addresses
    })
  )
  const outputs = Object.keys(result.metafile.outputs).map((output) => basename(output))
  const script = outputs.find((name) => /^viewer\.[^.]+\.js$/.test(name))
  const style = outputs.find((name) => /^viewer\.[^.]+\.css$/.test(name))
  if (!script || !style) {
    throw new Error(`Share viewer build produced no script or stylesheet: ${outputs.join(', ')}`)
  }
  const css = readFileSync(join(outDir, style), 'utf8')
  const { size } = statSync(join(outDir, script))
  if (size > MAX_SCRIPT_BYTES) {
    throw new Error(`Share viewer script is ${size} bytes: a module the page uses imports the app`)
  }
  const missing = REQUIRED_STYLE_RULES.filter((rule) => !rule.test(css))
  if (missing.length > 0) {
    throw new Error(`Share viewer stylesheet lacks app rules: ${missing.join(', ')}`)
  }
  const manifest = portable
    ? { script, style, version: contentVersion(outDir, [script, style]) }
    : { script, style }
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { script, style } = await buildArtifactShareViewer()
  console.log(`[artifact-share-viewer] wrote ${script} and ${style} to ${OUT_DIR}`)
}

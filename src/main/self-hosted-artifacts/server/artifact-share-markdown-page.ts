import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { ARTIFACT_SHARE_THEME_KEY } from '../../../shared/self-hosted-artifacts/artifact-share-documents-contract'
import { markdownRevision } from './artifact-share-markdown-revision'
import type { ArtifactShareViewerAssets } from './artifact-share-viewer-assets'

export const ARTIFACT_SHARE_DOCUMENT_ELEMENT_ID = 'orca-share-document'
export const ARTIFACT_SHARE_ROOT_ELEMENT_ID = 'orca-share-root'

// Why: when the page script does not come, nothing else is there to say so, or to show the text without it.
const WHEN_SCRIPT_FAILS = `addEventListener('error', ({ target, filename }) => {
  if (!target.src && !filename) return
  const show = () => {
    const loading = document.getElementById('orca-share-loading')
    if (!loading) return
    const root = loading.parentElement, chinese = /^zh/i.test(navigator.language)
    root.innerHTML = '<p id="orca-share-failed"><span></span><button type="button"></button></p>' + root.lastElementChild.textContent
    const [note, again] = root.firstElementChild.children
    note.textContent = chinese ? '阅读页面没能加载，下面是原文。' : 'The reading page could not be loaded. This is the text as it was written.'
    again.textContent = chinese ? '重新加载' : 'Reload'
    again.onclick = () => location.reload()
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', show)
  else show()
}, true)`

// Before anything is drawn: the page script would come too late and show the other colors first.
const THEME = `(() => {
  let chosen = null
  try { chosen = localStorage.getItem('${ARTIFACT_SHARE_THEME_KEY}') } catch {}
  const dark = chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
})()`

const GROUND_STYLE = `html{background:#fff}html.dark{background:#0a0a0a}`

const FAILURE_STYLE = `#orca-share-failed{box-sizing:border-box;max-width:920px;margin:0 auto;padding:24px 32px 0;display:flex;align-items:center;gap:12px;font:14px/1.5 system-ui,sans-serif}
#orca-share-failed button{flex:none;padding:3px 10px;border:1px solid #8886;border-radius:6px;background:none;color:inherit;font:inherit;cursor:pointer}`

const hashOf = (script: string): string =>
  `'sha256-${createHash('sha256').update(script).digest('base64')}'`

export const ARTIFACT_SHARE_MARKDOWN_PAGE_CSP = [
  "default-src 'none'",
  // Why: code blocks are highlighted by a WebAssembly module, which a script-src without this refuses to compile.
  `script-src 'self' 'wasm-unsafe-eval' ${hashOf(WHEN_SCRIPT_FAILS)} ${hashOf(THEME)}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: http: https:",
  "font-src 'self' data:",
  // Why: the page reads and posts reader comments to its own server, nowhere else.
  "connect-src 'self'",
  // Why: an html-box page runs in a sandboxed frame that starts from a page asset, which has no policy;
  // the answer to a form it posts is shown in its place.
  "frame-src 'self' http: https:",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Why in the head: the page uses this line again for the next document, and by then all below the root is its own.
const LOADING_STYLE = `
.orca-share-loading{position:fixed;inset:0 0 auto;z-index:60;height:2px;background:#006a78;transform-origin:0;animation:orca-share-load 3s .25s cubic-bezier(.1,.6,.2,1) both}
.dark .orca-share-loading{background:#00cae0}
@keyframes orca-share-load{from{transform:scaleX(0)}to{transform:scaleX(.9)}}`
// Why: on a slow device the page script takes a second to start.
const LOADING = `<div id="orca-share-loading" class="orca-share-loading"></div>
<noscript><style>.orca-share-loading{display:none}</style></noscript>`

/** JSON inside a script element must not be able to close the element or break a JS parser. */
function embedJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export function buildArtifactShareDocumentPage(input: {
  relativePath: string
  markdown?: string
  imageSizes?: Record<string, [width: number, height: number]>
  computerLabel: string
  viewer: ArtifactShareViewerAssets | null
}): string {
  const title = escapeHtml(basename(input.relativePath))
  const fallback =
    input.markdown === undefined
      ? '<a href="?raw=1">HTML</a>'
      : `<pre class="orca-share-fallback">${escapeHtml(input.markdown)}</pre>`
  if (!input.viewer) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body>${fallback}</body></html>`
  }
  // Why: readers cache page assets for a year, so a file that keeps its name needs a new address per version.
  const version = input.viewer.version ? `?v=${input.viewer.version}` : ''
  const documentJson = embedJson({
    title: basename(input.relativePath),
    relativePath: input.relativePath,
    ...(input.markdown === undefined
      ? { html: true }
      : {
          markdown: input.markdown,
          sourceVersion: markdownRevision(input.markdown),
          imageSizes: input.imageSizes
        }),
    computer: input.computerLabel
  })
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<meta name="theme-color">
<title>${title}</title>
<style>${GROUND_STYLE}${FAILURE_STYLE}${LOADING_STYLE}</style>
<script>${THEME}</script>
<link rel="stylesheet" href="/_share/assets/${input.viewer.style}${version}">
<script id="${ARTIFACT_SHARE_DOCUMENT_ELEMENT_ID}" type="application/json">${documentJson}</script>
<script>${WHEN_SCRIPT_FAILS}</script>
<script src="/_share/assets/${input.viewer.script}${version}" defer></script>
</head>
<body>
<div id="${ARTIFACT_SHARE_ROOT_ELEMENT_ID}">${LOADING}<noscript>${fallback}</noscript></div>
</body>
</html>`
}

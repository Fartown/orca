import { createHash } from 'node:crypto'
import { basename } from 'node:path'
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

const FAILURE_STYLE = `#orca-share-failed{box-sizing:border-box;max-width:920px;margin:0 auto;padding:24px 32px 0;display:flex;align-items:center;gap:12px;font:14px/1.5 system-ui,sans-serif}
#orca-share-failed button{flex:none;padding:3px 10px;border:1px solid #8886;border-radius:6px;background:none;color:inherit;font:inherit;cursor:pointer}`

const hashOf = (script: string): string =>
  `'sha256-${createHash('sha256').update(script).digest('base64')}'`

export const ARTIFACT_SHARE_MARKDOWN_PAGE_CSP = [
  "default-src 'none'",
  // Why: code blocks are highlighted by a WebAssembly module, which a script-src without this refuses to compile.
  `script-src 'self' 'wasm-unsafe-eval' ${hashOf(WHEN_SCRIPT_FAILS)}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: http: https:",
  "font-src 'self' data:",
  // Why: the page reads and posts reader comments to its own server, nowhere else; data: is the highlighter inlined in the page script.
  "connect-src 'self' data:",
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

// Why: on a slow device the page script takes a second to start; only then is there anything else to see.
const LOADING = `<style>
#orca-share-loading{position:fixed;inset:0;margin:auto;width:20px;height:20px;box-sizing:border-box;border:2px solid #8884;border-top-color:#888;border-radius:50%;animation:orca-share-turn .8s linear infinite,orca-share-appear 0s .3s backwards}
@keyframes orca-share-turn{to{transform:rotate(1turn)}}
@keyframes orca-share-appear{from{visibility:hidden}}
</style>
<div id="orca-share-loading"></div>
<noscript><style>#orca-share-loading{display:none}</style></noscript>`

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
      : { markdown: input.markdown, sourceVersion: markdownRevision(input.markdown) }),
    computer: input.computerLabel
  })
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="/_share/assets/${input.viewer.style}${version}">
<script id="${ARTIFACT_SHARE_DOCUMENT_ELEMENT_ID}" type="application/json">${documentJson}</script>
<style>${FAILURE_STYLE}</style>
<script>${WHEN_SCRIPT_FAILS}</script>
<script src="/_share/assets/${input.viewer.script}${version}" defer></script>
</head>
<body>
<div id="${ARTIFACT_SHARE_ROOT_ELEMENT_ID}">${LOADING}<noscript>${fallback}</noscript></div>
</body>
</html>`
}

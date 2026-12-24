import { basename } from 'node:path'
import type { ArtifactShareViewerAssets } from './artifact-share-viewer-assets'

export const ARTIFACT_SHARE_DOCUMENT_ELEMENT_ID = 'orca-share-document'
export const ARTIFACT_SHARE_ROOT_ELEMENT_ID = 'orca-share-root'

export const ARTIFACT_SHARE_MARKDOWN_PAGE_CSP = [
  "default-src 'none'",
  // Why: code blocks are highlighted by a WebAssembly module, which a script-src without this refuses to compile.
  "script-src 'self' 'wasm-unsafe-eval'",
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

export function buildArtifactShareMarkdownPage(input: {
  relativePath: string
  markdown: string
  computerLabel: string
  viewer: ArtifactShareViewerAssets | null
}): string {
  const title = escapeHtml(basename(input.relativePath))
  const fallback = `<pre class="orca-share-fallback">${escapeHtml(input.markdown)}</pre>`
  if (!input.viewer) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body>${fallback}</body></html>`
  }
  // Why: readers cache page assets for a year, so a file that keeps its name needs a new address per version.
  const version = input.viewer.version ? `?v=${input.viewer.version}` : ''
  const documentJson = embedJson({
    title: basename(input.relativePath),
    relativePath: input.relativePath,
    markdown: input.markdown,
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
<script src="/_share/assets/${input.viewer.script}${version}" defer></script>
</head>
<body>
<div id="${ARTIFACT_SHARE_ROOT_ELEMENT_ID}">${LOADING}<noscript>${fallback}</noscript></div>
</body>
</html>`
}

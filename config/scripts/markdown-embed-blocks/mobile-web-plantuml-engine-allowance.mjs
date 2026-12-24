import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { mobileWebBundleBrotliPath } from '../build/mobile-web-app/mobile-web-bundle-manifest.mjs'

// The PlantUML engine is one deferred chunk the phone page loads with its first plantuml fence;
// like the terminal fonts it has its own allowance, so it neither spends nor hides code growth in
// the eager budget. 3,331,425 bytes with @plantuml/core 1.2026.10, its themes and its icons
// (2026-12-24).
export const MOBILE_WEB_PLANTUML_ENGINE_MAX_BYTES = 3 * 1024 * 1024 + 512 * 1024

// A name the engine keeps its script-loading state under; no other code in the page has it.
const ENGINE_MARKER = '__pl_script_state'
// Only a chunk this large can be the engine, so the small ones are never read.
const ENGINE_MIN_BYTES = 1024 * 1024

async function readScript(bundleDir, asset) {
  // Shipped builds keep only the .br copy of compressed scripts.
  return asset.brotliByteLength !== undefined
    ? brotliDecompressSync(
        await readFile(join(bundleDir, mobileWebBundleBrotliPath(asset.path)))
      ).toString('utf8')
    : await readFile(join(bundleDir, asset.path), 'utf8')
}

/** Bytes of the bundle's PlantUML engine chunk: 0 without one, an error when it outgrew its allowance or was split. */
export async function plantUmlEngineAllowanceBytes(manifest, bundleDir) {
  const engines = []
  for (const asset of manifest.assets) {
    if (
      asset.contentType.startsWith('text/javascript') &&
      asset.byteLength >= ENGINE_MIN_BYTES &&
      (await readScript(bundleDir, asset)).includes(ENGINE_MARKER)
    ) {
      engines.push(asset)
    }
  }
  if (engines.length > 1) {
    throw new Error(
      `the PlantUML engine is in ${String(engines.length)} chunks (${engines.map(({ path }) => path).join(', ')}); it must stay one`
    )
  }
  const bytes = engines[0]?.byteLength ?? 0
  if (bytes > MOBILE_WEB_PLANTUML_ENGINE_MAX_BYTES) {
    throw new Error(
      `the PlantUML engine chunk is ${String(bytes)} bytes, over its allowance of ${String(MOBILE_WEB_PLANTUML_ENGINE_MAX_BYTES)}`
    )
  }
  return bytes
}

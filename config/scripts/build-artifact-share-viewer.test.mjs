import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ORCAD_ARTIFACTS } from '../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts'
import { orcadStandaloneTemplateCommonFilenames } from '../../src/shared/remote-runtime/orcad-distribution/orcad-standalone-artifacts'
import { buildArtifactShareViewer } from './build-artifact-share-viewer.mjs'

const directories = []
afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function buildInto(options) {
  const directory = mkdtempSync(join(tmpdir(), 'artifact-share-viewer-'))
  directories.push(directory)
  return buildArtifactShareViewer(directory, options).then((manifest) => ({ directory, manifest }))
}

describe('artifact share viewer build', () => {
  it('styles the page with the app stylesheet compiled for the components it renders', async () => {
    const { directory, manifest } = await buildInto({ portable: false })
    const css = readFileSync(join(directory, manifest.style), 'utf8')

    // Callouts are an app component; their utilities exist only if the graph was scanned.
    expect(css).toContain('.share-panel')
    expect(css).toContain('.border-callout-note')
    expect(css).toContain('--editor-surface')
    expect(readdirSync(directory).some((name) => /^Geist-Variable\..+\.woff2$/.test(name))).toBe(
      true
    )
  }, 120_000)

  it('ships exactly the files the SSH host deploy lists, with fonts inline', async () => {
    const { directory } = await buildInto({ portable: true })
    const files = [
      'board.orcad.js',
      'diagrams.orcad.js',
      'highlights.orcad.wasm',
      'html-box-frame.orcad.html',
      'html-box.orcad.js',
      'html-lines.orcad.js',
      'manifest.json',
      'math.orcad.js',
      'viewer.orcad.css',
      'viewer.orcad.js'
    ]

    expect(readdirSync(directory).sort()).toEqual(files)
    // A file missing from either list is built but never reaches the host.
    const deployed = [
      ORCAD_ARTIFACTS.map(({ filename }) => filename),
      orcadStandaloneTemplateCommonFilenames([])
    ].map((list) =>
      list
        .filter((filename) => filename.startsWith('artifact-share-viewer/'))
        .map((filename) => basename(filename))
        .sort()
    )
    expect(deployed).toEqual([files, files])
  }, 120_000)

  it('keeps what few documents need out of the page script, which names the files beside it', async () => {
    // By file, a name only its own code holds.
    const markers = {
      board: 'data-board-outline',
      'html-box': 'data-html-box',
      math: 'KaTeX parse error',
      'html-lines': 'content-visibility'
    }
    for (const portable of [false, true]) {
      const { directory, manifest } = await buildInto({ portable })
      const pageScript = readFileSync(join(directory, manifest.script), 'utf8')
      for (const [name, marker] of Object.entries(markers)) {
        const file = readdirSync(directory).find((candidate) => candidate.startsWith(`${name}.`))

        expect(readFileSync(join(directory, file), 'utf8')).toContain(marker)
        expect(pageScript).toContain(file)
        expect(pageScript).not.toContain(marker)
      }
    }
  }, 240_000)
})

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveSessionFilePath } from '../native-chat/session-file-resolver'

const ID = '019b2222-3333-7444-8555-666677778888'

let root: string

function writeRollout(sessionsDir: string, id = ID): string {
  const dir = join(sessionsDir, '2026', '12', '11')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `rollout-2026-12-11T10-00-00-${id}.jsonl`)
  writeFileSync(path, '{}\n')
  return path
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'trae-session-lookup-'))
  // Pin every home either agent could search, so nothing reads the real ~/.codex or ~/.trae.
  vi.stubEnv('ORCA_USER_DATA_PATH', join(root, 'orca'))
  vi.stubEnv('CODEX_HOME', join(root, 'codex'))
  vi.stubEnv('TRAE_HOME', join(root, 'trae'))
  vi.stubEnv('TRAECLI_HOME', join(root, 'trae-cli'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

describe('TRAE session file lookup by ID', () => {
  it('searches only TRAE homes, even when a Codex home holds the same ID, and leaves Codex unchanged', async () => {
    const managedCodex = writeRollout(join(root, 'orca', 'codex-runtime-home', 'home', 'sessions'))
    writeRollout(join(root, 'codex', 'sessions'))

    expect(await resolveSessionFilePath('trae', ID)).toBeNull()
    expect(await resolveSessionFilePath('trae', ID, { includeCompressedCodex: true })).toBeNull()

    const trae = writeRollout(join(root, 'trae-cli', 'sessions'))
    expect(await resolveSessionFilePath('trae', ID)).toBe(trae)
    expect(await resolveSessionFilePath('trae', ID, { includeCompressedCodex: true })).toBe(trae)
    expect(await resolveSessionFilePath('codex', ID)).toBe(managedCodex)

    // The hook's path stays authoritative over the ID lookup.
    const hookPath = writeRollout(join(root, 'elsewhere'))
    expect(await resolveSessionFilePath('trae', ID, { transcriptPath: hookPath })).toBe(hookPath)
  })
})

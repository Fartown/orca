import { expect, it } from 'vitest'
import { resolveScannedSessionDisplayName } from '../../shared/session-names/scanned-session-display-name'
import { parseAntigravitySessionContent } from '../ai-vault/scanners/antigravity/session-scanner-antigravity-parser'

const SESSION_ID = '9a4f8b21-3c6d-4e7a-8b10-1f2e3d4c5b6a'
const FILE = {
  path: `/home/ada/.gemini/antigravity-cli/brain/${SESSION_ID}/.system_generated/logs/transcript_full.jsonl`,
  mtimeMs: 1,
  modifiedAt: '2026-12-01T10:05:00.000Z'
}
const LINK = `https://chat.example.com/client/message/link/open?token=${'A'.repeat(40)}%2F${'b'.repeat(12)}%3D`

async function scannedName(opening: string): Promise<string | undefined> {
  const line = JSON.stringify({
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    content: `<USER_REQUEST>${opening}</USER_REQUEST>`,
    created_at: '2026-12-01T10:00:00.000Z'
  })
  const session = await parseAntigravitySessionContent(FILE, line, 'linux')
  return session ? resolveScannedSessionDisplayName(session) : undefined
}

it('names an Antigravity session after the words that follow an opening link', async () => {
  expect(await scannedName(`${LINK} 查一下这个问题`)).toBe('查一下这个问题')
  expect(await scannedName(LINK)).toBe(`${LINK.slice(0, 93)}...`)
})

it('keeps a native title ahead of the derived name when a row has no usable name evidence', () => {
  const row = {
    id: 'row',
    agent: 'antigravity' as const,
    sessionId: SESSION_ID,
    title: 'Native title',
    titleKind: 'named' as const,
    generatedTitle: '查一下这个问题'
  }
  expect(resolveScannedSessionDisplayName(row)).toBe('Native title')
  expect(
    resolveScannedSessionDisplayName(row, {
      cached: { providerName: { kind: 'unavailable' }, generatedTitle: '查一下这个问题' }
    })
  ).toBe('Native title')
})

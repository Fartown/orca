import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readWorkerTranscript } from '../runtime/orchestration/workers/transcripts/worker-transcript-read'
import { antigravitySessionLogDirs } from './antigravity-session-read'

const ID = '4f2f59b0-868a-4196-89e6-991917132bea'
const OTHER = 'e2a28a99-516d-4021-80ee-4320d31aa4a0'

const logs = (root: string, id: string): string =>
  join(root, 'brain', id, '.system_generated', 'logs')

describe('antigravity session read', () => {
  let root: string | null = null
  afterEach(async () => {
    if (root) {
      await rm(root, { recursive: true, force: true })
      root = null
    }
  })

  it('opens only the conversation’s own transcript folder', () => {
    const home = '/home/u'
    const own = `/home/u/.gemini/antigravity-cli/brain/${ID}/.system_generated/logs`
    // A hook path for another conversation, or any other file, is never opened.
    expect(antigravitySessionLogDirs(ID, `${logs('/x', OTHER)}/transcript.jsonl`, home)).toEqual([
      own
    ])
    expect(antigravitySessionLogDirs(ID, '/etc/passwd', home)).toEqual([own])
    expect(antigravitySessionLogDirs(ID, `${logs('/x', ID)}/notes.jsonl`, home)).toEqual([own])
    expect(antigravitySessionLogDirs(ID, `${logs('/x', ID)}/transcript.jsonl`, home)).toEqual([
      logs('/x', ID),
      own
    ])
    expect(antigravitySessionLogDirs('../../etc', undefined, home)).toEqual([])
  })

  it('reads the full transcript’s words when the hook named the compact one', async () => {
    root = await mkdtemp(join(tmpdir(), 'agy-read-'))
    const dir = logs(root, ID)
    await mkdir(dir, { recursive: true })
    const step = (index: number, fields: Record<string, unknown>): string =>
      JSON.stringify({ step_index: String(index), created_at: '2026-12-10T08:00:00Z', ...fields })
    await writeFile(
      join(dir, 'transcript.jsonl'),
      step(9, { source: 'SYSTEM', type: 'CHECKPOINT' })
    )
    await writeFile(
      join(dir, 'transcript_full.jsonl'),
      `${[
        step(1, {
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          content: '<USER_REQUEST>\n合入吧\n</USER_REQUEST>'
        }),
        step(2, { source: 'MODEL', type: 'PLANNER_RESPONSE', content: '', tool_calls: [] }),
        step(3, { source: 'MODEL', type: 'GENERIC', content: 'tool output' }),
        step(4, { source: 'MODEL', type: 'PLANNER_RESPONSE', content: '全部收尾完成' })
      ].join('\n')}\n`
    )
    const result = await readWorkerTranscript({
      agent: 'antigravity',
      sessionId: ID,
      transcriptPath: join(dir, 'transcript.jsonl')
    })
    expect(result.ok).toBe(true)
    expect(
      result.ok &&
        result.messages.map((message) => [
          message.role,
          message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
        ])
    ).toEqual([
      ['user', '合入吧'],
      ['assistant', '全部收尾完成']
    ])
  })
})

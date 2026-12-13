// TRAE 当执行 agent 时,守卫材料里的会话目录取 TRAE 自己的,对话摘要按 codex 解码。
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { guardMaterials } from './guard-materials.mjs'

test('TRAE 执行 agent:会话目录是 TRAE 的,摘要按 codex 解码', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'goal-trae-guard-'))
  const home = path.join(dir, 'home')
  const realHome = process.env.HOME
  // 默认会话目录按 HOME 找;指到临时目录,不读真实的 ~/.trae 和 ~/.codex。
  process.env.HOME = home
  t.after(async () => {
    process.env.HOME = realHome
    await rm(dir, { recursive: true, force: true })
  })
  await mkdir(path.join(home, '.codex', 'sessions'), { recursive: true })
  const sessions = path.join(dir, 'managed-trae-home', 'cli', 'sessions')
  const families = []
  const run = {
    current: {
      key: 'k',
      objective: 'o',
      worktreePath: dir,
      terminalHandle: 'h',
      guard: { logDir: path.join(dir, 'guard') }
    },
    lastRow: {
      agentType: 'trae',
      transcriptPath: path.join(sessions, '2026', '12', '13', 'rollout-2026-12-13T10-00-00-x.jsonl')
    }
  }

  const { vars } = await guardMaterials(run, 'wake', {
    sequence: 1,
    digestTranscript: async ({ family }) => {
      families.push(family)
      return { text: 'digest', cursor: null }
    }
  })

  assert.deepEqual(families, ['codex'])
  assert.equal(
    vars.sessionDir,
    `${sessions}（trae，执行 agent 所用的会话目录,按 cwd 筛选本工作区）`
  )
  assert.ok(!vars.digestPath.startsWith('不可用'), vars.digestPath)
})

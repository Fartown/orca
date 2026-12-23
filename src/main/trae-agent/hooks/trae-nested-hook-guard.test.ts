import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { getTraeManagedScript } from './trae-hook-script'

describe.skipIf(process.platform === 'win32')('TRAE nested hook delivery', () => {
  let dir: string
  let server: Server
  let port: number
  let delivered: string[]

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'orca-trae-nested-'))
    delivered = []
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk
      })
      req.on('end', () => {
        delivered.push(body)
        res.end('ok')
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    port = typeof address === 'object' && address ? address.port : 0
    writeFileSync(join(dir, 'hook.sh'), getTraeManagedScript('posix'))
    writeFileSync(join(dir, 'endpoint.env'), '')
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  function send(
    callers: { TRAECLI_THREAD_ID?: string; CODEX_THREAD_ID?: string; CLAUDE_JOB_DIR?: string },
    offline = false
  ) {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('ORCA_'))
    )
    return runProcess({
      program: '/bin/sh',
      args: [join(dir, 'hook.sh')],
      timeoutMs: 5_000,
      env: {
        ...env,
        TRAECLI_THREAD_ID: '',
        CODEX_THREAD_ID: '',
        CLAUDE_JOB_DIR: '',
        ...callers,
        ORCA_PANE_KEY: 'tab:11111111-1111-4111-8111-111111111111',
        ORCA_AGENT_HOOK_PORT: offline ? '' : String(port),
        ORCA_AGENT_HOOK_TOKEN: 'test',
        ORCA_AGENT_HOOK_ENDPOINT: join(dir, 'endpoint.env')
      },
      input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'B' })
    })
  }

  // A traecli run from a TRAE or Codex shell tool, or a Claude background job that inherited the
  // pane's env, must not take over the pane.
  it.each([{ TRAECLI_THREAD_ID: 'A' }, { CODEX_THREAD_ID: 'A' }, { CLAUDE_JOB_DIR: '/tmp/job' }])(
    'drops a hook nested under %o before HTTP and spooling',
    async (caller) => {
      expect(await send(caller)).toMatchObject({ code: 0, stderr: '', timedOut: false })
      await send(caller, true)
      expect(delivered).toHaveLength(0)
      expect(readdirSync(dir).sort()).toEqual(['endpoint.env', 'hook.sh'])
    }
  )

  it('keeps a top-level hook', async () => {
    await send({})
    expect(delivered).toHaveLength(1)
  })
})

it('skips Windows nested hooks before posting', () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  try {
    const script = getTraeManagedScript('local')
    for (const guard of [
      'if defined TRAECLI_THREAD_ID exit /b 0',
      'if defined CODEX_THREAD_ID exit /b 0',
      'if not "%CLAUDE_JOB_DIR%"=="" exit /b 0'
    ]) {
      expect(script.indexOf(guard)).toBeGreaterThan(-1)
      expect(script.indexOf(guard)).toBeLessThan(script.indexOf('curl.exe'))
    }
  } finally {
    vi.restoreAllMocks()
  }
})

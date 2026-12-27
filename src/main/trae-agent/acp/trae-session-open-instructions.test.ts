import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import {
  ACP_PROTOCOL_VERSION,
  type InitializeResponse
} from '../../acp/generated/acp-protocol.generated'
import { AcpStructuredOptions } from '../../acp/options/acp-structured-options'
import { setupAcpSession, type AcpSessionStartOptions } from '../../acp/protocol/acp-session-setup'
import { initializeAcpStructuredSession } from '../../acp/session/start/acp-structured-handshake'
import { TRAE_LAUNCH_SPEC } from './trae-acp-launch-spec'

const INITIALIZED: InitializeResponse = {
  protocolVersion: ACP_PROTOCOL_VERSION,
  agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } }
}

async function sessionOpenRequests(resume: boolean): Promise<[string, unknown][]> {
  const requests: [string, unknown][] = []
  const instructions = await TRAE_LAUNCH_SPEC.instructions!.launch({
    text: 'Stay on the release branch.',
    file: async () => '',
    folder: async () => '',
    emptyFolder: async () => '',
    env: {},
    cwd: tmpdir(),
    version: '0.221.0'
  })
  const connection = {
    exited: false,
    closed: false,
    stderrTail: () => '',
    initialize: async () => INITIALIZED,
    start: async (
      options: AcpSessionStartOptions,
      accept: (started: Awaited<ReturnType<typeof setupAcpSession>>) => void
    ) =>
      setupAcpSession(
        INITIALIZED,
        options,
        async (method, params, schema, received) => {
          requests.push([method, params])
          const parsed = schema.parse(method === 'session/new' ? { sessionId: 'thread-1' } : {})
          received?.(parsed)
          return parsed
        },
        accept
      )
  }
  const lane = {
    dispose: () => {},
    apply: () => {},
    onTurnOpened: () => {},
    translator: { finishLoad: () => {}, contextModels: () => [] }
  }
  const input = {
    acquire: { identity: { sessionId: 'chat-1' }, fence: 1, permissionMode: 'own' },
    signal: new AbortController().signal,
    deps: { now: () => 42 },
    launch: {
      spec: TRAE_LAUNCH_SPEC,
      cwd: tmpdir(),
      env: {},
      ...instructions,
      ...(resume
        ? {
            resume: {
              sessionId: 'thread-1',
              key: 'k',
              mayBeUnsaved: async () => false,
              lossKeys: []
            }
          }
        : {})
    },
    connection,
    options: new AcpStructuredOptions(),
    prompts: { withdrawAll: () => {}, withdrawPrompt: () => {} },
    child: {
      ended: false,
      closeRequested: false,
      journalClosed: null,
      connection,
      spec: TRAE_LAUNCH_SPEC
    },
    abandoned: () => false,
    lanes: { create: () => lane, clear: () => {}, finishLoad: () => null },
    onSettled: () => {},
    onSessionLost: () => {}
  }
  await initializeAcpStructuredSession(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handshake-read members are exercised here.
    input as unknown as Parameters<typeof initializeAcpStructuredSession>[0]
  )
  return requests
}

it('gives a TRAE chat its standing instructions on a new session and on every reopen', async () => {
  const systemPrompt = {
    mode: 'append',
    content: [{ type: 'text', text: 'Stay on the release branch.' }]
  }
  expect(await sessionOpenRequests(false)).toEqual([
    ['session/new', expect.objectContaining({ systemPrompt })]
  ])
  expect(await sessionOpenRequests(true)).toEqual([
    ['session/resume', expect.objectContaining({ sessionId: 'thread-1', systemPrompt })]
  ])
})

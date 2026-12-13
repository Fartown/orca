// TRAE CLI (a Codex fork) marks its shell tools with TRAECLI_THREAD_ID; the nested-hook guards read both.
const TOOL_CALLER_IDENTITY_KEYS = new Set(['CODEX_THREAD_ID', 'TRAECLI_THREAD_ID'])

export function removeCodexToolCallerIdentity(env: NodeJS.ProcessEnv): void {
  // A new Orca-owned PTY is not a tool subprocess of the agent that launched its host.
  for (const key of Object.keys(env)) {
    if (TOOL_CALLER_IDENTITY_KEYS.has(process.platform === 'win32' ? key.toUpperCase() : key)) {
      delete env[key]
    }
  }
}

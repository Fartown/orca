// TRAE CLI stamps its shell tools as Codex does; a process Orca starts must not inherit the caller's identity.
export const TRAE_SESSION_STAMP_ENV_KEYS = [
  'TRAECLI_THREAD_ID',
  'TRAECLI_SESSION_ID',
  'TRAECLI_VERSION',
  'TRAECLI_CI'
] as const

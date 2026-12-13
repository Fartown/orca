import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveAbsoluteDirOverride } from '../../shared/file-access/absolute-dir-override'

// Every path is resolved on the host that runs TRAE CLI; callers on another machine pass its home.

/** TRAE CLI's config home: traecli.toml (including hook trust), skills and plugins. */
export function traeHomeDir(
  env: NodeJS.ProcessEnv = process.env,
  homePath: string = homedir()
): string {
  return resolveAbsoluteDirOverride(env.TRAE_HOME, join(homePath, '.trae'))
}

/** The CLI's own data: hooks.json, the sign-in, session transcripts and state databases. */
export function traeCliDataDir(
  env: NodeJS.ProcessEnv = process.env,
  homePath: string = homedir()
): string {
  return resolveAbsoluteDirOverride(env.TRAECLI_HOME, join(traeHomeDir(env, homePath), 'cli'))
}

/** Root of `YYYY/MM/DD/rollout-<time>-<session id>.jsonl`, the same layout Codex writes. */
export function traeSessionsDir(
  env: NodeJS.ProcessEnv = process.env,
  homePath: string = homedir()
): string {
  return join(traeCliDataDir(env, homePath), 'sessions')
}

export function traeHooksJsonPath(
  env: NodeJS.ProcessEnv = process.env,
  homePath: string = homedir()
): string {
  return join(traeCliDataDir(env, homePath), 'hooks.json')
}

export function traeConfigTomlPath(
  env: NodeJS.ProcessEnv = process.env,
  homePath: string = homedir()
): string {
  return join(traeHomeDir(env, homePath), 'traecli.toml')
}

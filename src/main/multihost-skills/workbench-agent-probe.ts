import { isAbsolute, normalize, relative } from 'node:path'
import { z } from 'zod'
import type { AgentRuntimeStatus } from '../../shared/multihost-skills/workbench-contract'
import {
  runCodexAppServerSession,
  type CodexAppServerRpc
} from '../codex/app-server/codex-app-server-session'
import { resolveHiddenProbeCwdAsync } from '../lib/hidden-probe-cwd'

export async function runCodexProbe<T>(
  command: string,
  home: string,
  body: (rpc: CodexAppServerRpc) => Promise<T>
) {
  return runCodexAppServerSession(
    {
      command,
      args: [
        'app-server',
        '-c',
        'features.remote_plugin=false',
        '-c',
        'analytics.enabled=false',
        '-c',
        'check_for_update_on_startup=false'
      ],
      cwd: await resolveHiddenProbeCwdAsync(),
      cliPath: command,
      env: { CODEX_HOME: home },
      envToDelete: ['ORCA_CODEX_HOME', 'OPENAI_API_KEY', 'CODEX_API_KEY'],
      timeoutMs: 3000,
      treeKillOnFinish: true
    },
    body
  ).catch(() => {
    // RPC failures and TOML parser diagnostics can include credentials from config.toml.
    throw new Error('Codex could not process the skill request. Check config.toml and try again.')
  })
}

function key(path: string) {
  return process.platform === 'win32' ? normalize(path).toLowerCase() : normalize(path)
}

export async function codexSkillReport(command: string, home: string, cwd: string) {
  const answer = await runCodexProbe(command, home, (rpc) =>
    rpc.request('skills/list', { cwds: [cwd], forceReload: true })
  )
  const row = z.object({
    name: z.string(),
    path: z.string().nullish(),
    enabled: z.boolean().optional()
  })
  const response = z
    .object({ data: z.array(z.object({ cwd: z.string(), skills: z.array(row) })) })
    .parse(answer)
  const entry = response.data.find((item) => isAbsolute(item.cwd) && relative(item.cwd, cwd) === '')
  if (!entry) {
    throw new Error('Codex did not report this folder')
  }
  const paths = new Map<string, z.infer<typeof row>>()
  const enabledNames = new Map<string, number>()
  for (const skill of entry.skills) {
    if (skill.path && isAbsolute(skill.path)) {
      paths.set(key(skill.path), skill)
    }
    if (skill.enabled) {
      enabledNames.set(skill.name, (enabledNames.get(skill.name) ?? 0) + 1)
    }
  }
  function report(path: string): AgentRuntimeStatus {
    const match = paths.get(key(path))
    if (match?.enabled === undefined) {
      return { agent: 'codex', state: 'unknown', reason: 'not-reported' }
    }
    const other = (enabledNames.get(match.name) ?? 0) > Number(match.enabled)
    return {
      agent: 'codex',
      path,
      state: match.enabled ? 'enabled' : 'disabled',
      ...(other ? { reason: 'other-source' } : {})
    }
  }
  report.nameAt = (path: string) => paths.get(key(path))?.name
  return report
}

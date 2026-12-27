import { buildWindowsAgentHookPostCommand } from '../../agent-hooks/installation/commands/windows-agent-hook-post-command'
import {
  WINDOWS_CLAUDE_BACKGROUND_JOB_GUARD,
  buildPosixClaudeBackgroundJobGuardLines
} from '../../agent-hooks/installation/scripts/claude-background-job-guard'
import { buildPosixFormHookPostCommand } from '../../agent-hooks/installation/scripts/hook-post-command'
import { buildHookTmuxPaneCapture } from '../../agent-hooks/installation/scripts/hook-process-capture'
import {
  WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND,
  buildPosixHookPayloadCapture,
  buildPosixHookSpoolLines,
  buildWindowsHookEnvironmentGuardLines
} from '../../agent-hooks/installation/scripts/hook-stdin-contract'
import { buildTraeNestedHookGuard } from './trae-nested-hook-guard'

/** The script every TRAE hook entry runs; it posts the Codex-shaped payload to `/hook/trae`. */
export function getTraeManagedScript(target: 'local' | 'posix' = 'local'): string {
  if (target === 'local' && process.platform === 'win32') {
    return [
      '@echo off',
      'setlocal DisableDelayedExpansion',
      // Refresh endpoint credentials for PTYs that outlive an Orca restart.
      WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND,
      ...buildWindowsHookEnvironmentGuardLines(),
      ...buildTraeNestedHookGuard('win32'),
      WINDOWS_CLAUDE_BACKGROUND_JOB_GUARD,
      buildWindowsAgentHookPostCommand('trae'),
      'exit /b 0',
      ''
    ].join('\r\n')
  }

  return [
    '#!/bin/sh',
    // Outside Orca it still reads its input first, like Codex's script.
    ...buildPosixHookPayloadCapture(undefined, undefined, { guardPane: false }),
    ...buildTraeNestedHookGuard('posix'),
    // Like Codex's script: a hook from inside tmux names the server that keeps the conversation alive.
    ...buildHookTmuxPaneCapture(),
    ...buildPosixHookSpoolLines('trae'),
    ...buildPosixClaudeBackgroundJobGuardLines(),
    // Refresh endpoint credentials for PTYs that outlive an Orca restart.
    'if [ -n "$ORCA_AGENT_HOOK_ENDPOINT" ] && [ -r "$ORCA_AGENT_HOOK_ENDPOINT" ]; then',
    '  . "$ORCA_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    'fi',
    'if [ -z "$ORCA_AGENT_HOOK_PORT" ] || [ -z "$ORCA_AGENT_HOOK_TOKEN" ] || [ -z "$ORCA_PANE_KEY" ]; then',
    '  spool_hook_event',
    '  exit 0',
    'fi',
    // Bound stalled posts and keep large payloads and tokens off argv.
    ...buildPosixFormHookPostCommand({
      pathname: '/hook/trae',
      includeLaunchToken: true,
      dataUrlencodeFields: [
        'paneKey=${ORCA_PANE_KEY}',
        'tabId=${ORCA_TAB_ID}',
        'worktreeId=${ORCA_WORKTREE_ID}',
        'env=${ORCA_AGENT_HOOK_ENV}',
        'version=${ORCA_AGENT_HOOK_VERSION}',
        'tmuxPane=${orca_tmux_pane:-}'
      ],
      suffix: ' >/dev/null 2>&1 || spool_hook_event'
    }),
    'exit 0',
    ''
  ].join('\n')
}

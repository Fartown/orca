import { codexTerminalMcpArgs } from '../mcp-servers/terminal/codex-terminal-mcp-args'
import {
  cliRefusal,
  NOT_PLAIN,
  skip,
  withArgs,
  type TerminalMcpAdapter
} from '../mcp-servers/terminal/terminal-mcp-delivery'
import { WSL_INTEROP_ENV } from '../mcp-servers/terminal/terminal-mcp-wsl-servers'

// The first TRAE CLI release whose `-c mcp_servers.*`, `bearer_token_env_var` and stdio `env_vars`
// Orca has verified.
export const TRAE_TERMINAL_MCP_MIN_VERSION = '0.221.0'

/** TRAE CLI reads Codex's `-c mcp_servers.<name>.*` overrides from traecli.toml's own schema. */
export const traeTerminalMcpAdapter: TerminalMcpAdapter = {
  agent: 'trae',
  executables: ['traecli'],
  wsl: true,
  async deliver(launch, executable) {
    const refused = await cliRefusal(
      launch,
      executable,
      { version: TRAE_TERMINAL_MCP_MIN_VERSION },
      `Update TRAE CLI to ${TRAE_TERMINAL_MCP_MIN_VERSION} or later to use Orca’s servers in its terminal`
    )
    if (refused) {
      return refused
    }
    const relayed = launch.servers.some((server) => 'url' in server && server.headers)
    // Like Codex, TRAE starts a stdio server with a trimmed env; the guest's `orca` needs interop's.
    const { args, skipped } = codexTerminalMcpArgs(launch.servers, launch.shell, {
      names: launch.wsl?.interop ?? new Set<string>(),
      vars: WSL_INTEROP_ENV
    })
    if (skipped.length > 0) {
      console.warn(
        `[mcp-servers] ${skipped.join(', ')} can’t be passed to TRAE CLI in this terminal; its session starts without them`
      )
    }
    if (args.length === 0) {
      return skip('none of its servers can be passed through this shell')
    }
    const command = withArgs(launch, this.executables, args)
    return command ? { delivered: true, command, tokenInEnv: relayed } : skip(NOT_PLAIN)
  }
}

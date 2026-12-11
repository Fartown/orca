import { codexTerminalMcpArgs } from '../mcp-servers/terminal/codex-terminal-mcp-args'
import {
  cliRefusal,
  NOT_PLAIN,
  skip,
  withArgs,
  type TerminalMcpAdapter
} from '../mcp-servers/terminal/terminal-mcp-delivery'

// The first TRAE CLI release whose `-c mcp_servers.*` and `bearer_token_env_var` Orca has verified.
export const TRAE_TERMINAL_MCP_MIN_VERSION = '0.221.0'

/** TRAE CLI reads Codex's `-c mcp_servers.<name>.*` overrides from traecli.toml's own schema. */
export const traeTerminalMcpAdapter: TerminalMcpAdapter = {
  agent: 'trae',
  executables: ['traecli'],
  // WSL guests need Codex's env_vars interop forwarding, unverified for TRAE CLI.
  wsl: false,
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
    const { args, skipped } = codexTerminalMcpArgs(launch.servers, launch.shell)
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

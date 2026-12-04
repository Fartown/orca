type CreatedTerminalIdentity = {
  ptyId?: string | null
  incarnationId?: string | null
}

export function assertAdoptedTerminalBinding(
  worktreeId: string,
  terminal: CreatedTerminalIdentity,
  current: CreatedTerminalIdentity & { worktreeId: string }
): void {
  if (
    current.worktreeId !== worktreeId ||
    (terminal.ptyId != null && terminal.ptyId !== current.ptyId) ||
    (terminal.incarnationId != null && terminal.incarnationId !== current.incarnationId)
  ) {
    throw new Error('terminal_handle_stale')
  }
}

import type { TerminalProcessInspection } from '#shared/terminal/pty/lifecycle/terminal-process-inspection'
import { foregroundObservationForHandle } from '../../../terminal-shell-mode-recovery/foreground-observation-for-handle'
import type { TerminalQueriesDeps } from './terminal-queries-contract'

export type TerminalInspectionOptions = {
  expectedIncarnationId?: string
  scanChildProcesses?: boolean
  includeForegroundCommandLines?: boolean
  foregroundOnly?: boolean
}

/** What runs in a terminal now, as its host says. */
export async function inspectTerminalProcess(
  { records, ptyHost }: Pick<TerminalQueriesDeps, 'records' | 'ptyHost'>,
  handle: string,
  options?: TerminalInspectionOptions
): Promise<TerminalProcessInspection> {
  // Read off the leaf each time: its terminal may be replaced while the host answers.
  const leaf = records.resolveLiveLeafForHandle(handle)
  if (!leaf?.ptyId || !ptyHost.ptyController) {
    throw new Error('terminal_gone')
  }
  if (ptyHost.ptyController.inspectProcess) {
    // Preserve one-argument unfenced calls; providers may use arity to select legacy versus fenced inspection.
    const inspection =
      options === undefined
        ? await ptyHost.ptyController.inspectProcess(leaf.ptyId)
        : await ptyHost.ptyController.inspectProcess(leaf.ptyId, options)
    return foregroundObservationForHandle(inspection, leaf.ptyId, handle)
  }
  const foregroundProcess = await ptyHost.ptyController.getForegroundProcess(leaf.ptyId)
  const hasChildProcesses = (await ptyHost.ptyController.hasChildProcesses?.(leaf.ptyId)) ?? false
  return { foregroundProcess, hasChildProcesses }
}

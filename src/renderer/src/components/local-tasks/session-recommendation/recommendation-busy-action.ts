/** Holds a busy flag across one async action; outside components because React Compiler skips try/finally. */
export async function runWhileBusy<T>(
  setBusy: (busy: T) => void,
  busy: T,
  idle: T,
  action: () => Promise<unknown>
): Promise<void> {
  setBusy(busy)
  try {
    await action()
  } finally {
    setBusy(idle)
  }
}

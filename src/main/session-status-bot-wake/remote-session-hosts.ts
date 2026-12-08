// The desktop's own view of its paired Orca Servers (an SSH host's managed server is one), handed
// in at startup because the code that reaches them loads Electron and this feature's graph must not.
import type { MobileDesktopRelayHosts } from '../runtime/mobile-desktop-relay/mobile-desktop-relay-hosts'

/** The shared connection layer's verdicts and streams; this feature never dials a host itself. */
export type RemoteSessionHosts = Pick<
  MobileDesktopRelayHosts,
  'list' | 'call' | 'watchChanges' | 'onStatusChanged' | 'onCatalogChanged'
>

let provided: RemoteSessionHosts | null = null
const listeners = new Set<() => void>()

export function provideRemoteSessionHosts(hosts: RemoteSessionHosts | null): void {
  provided = hosts
  for (const listener of listeners) {
    listener()
  }
}

/** Null in a runtime that was given none (tests): then only this computer's sessions are watched. */
export function remoteSessionHosts(): RemoteSessionHosts | null {
  return provided
}

export function onRemoteSessionHostsProvided(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

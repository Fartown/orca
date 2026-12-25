import { Component, type ReactNode } from 'react'

type MobileEmbedGuardProps = { children: ReactNode; onFault: () => void }

/** Keeps what goes wrong in one block to that block; without it the whole page is replaced. */
export class MobileEmbedGuard extends Component<MobileEmbedGuardProps, { faulted: boolean }> {
  override state = { faulted: false }

  static getDerivedStateFromError(): { faulted: boolean } {
    return { faulted: true }
  }

  override componentDidCatch(): void {
    this.props.onFault()
  }

  override render(): ReactNode {
    return this.state.faulted ? null : this.props.children
  }
}

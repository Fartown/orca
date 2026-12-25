import { Component, type ReactNode } from 'react'

type EmbedGuardProps = { children: ReactNode; onFault: () => void }

/** Keeps what goes wrong in one block to that block; the document around it stays. */
export class EmbedGuard extends Component<EmbedGuardProps, { faulted: boolean }> {
  state = { faulted: false }

  static getDerivedStateFromError(): { faulted: boolean } {
    return { faulted: true }
  }

  componentDidCatch(): void {
    this.props.onFault()
  }

  render(): ReactNode {
    return this.state.faulted ? null : this.props.children
  }
}

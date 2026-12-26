import type { ReactTestInstance } from 'react-test-renderer'

export function findByHostType(root: ReactTestInstance, hostType: string): ReactTestInstance {
  return root.find((node) => node.type === hostType)
}

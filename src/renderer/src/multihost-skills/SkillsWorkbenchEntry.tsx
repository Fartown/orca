import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { useAppStore } from '@/store'
const SkillsWorkbench = lazy(() => import('@/multihost-skills/SkillsWorkbench'))
export function SkillsWorkbenchEntry({
  Catalog
}: {
  Catalog: ComponentType<{ onOpenWorkbench: () => void }>
}): React.JSX.Element {
  const [workbench, setWorkbench] = useState(false)
  const pending = useAppStore((s) => Boolean(s.pendingSkillShareId || s.pendingSkillsSharedView))
  useEffect(() => {
    if (pending) {
      setWorkbench(false)
    }
  }, [pending])
  return workbench && !pending ? (
    <Suspense fallback={null}>
      <SkillsWorkbench onBack={() => setWorkbench(false)} />
    </Suspense>
  ) : (
    <Catalog onOpenWorkbench={() => setWorkbench(true)} />
  )
}

import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { useAppStoreFields } from '@/store/use-app-store-keys'
const SkillsWorkbench = lazy(() => import('@/multihost-skills/SkillsWorkbench'))
export function SkillsWorkbenchEntry({
  Catalog
}: {
  Catalog: ComponentType<{ onOpenWorkbench: () => void }>
}): React.JSX.Element {
  const [workbench, setWorkbench] = useState(false)
  const pending = useAppStoreFields(['pendingSkillShareId', 'pendingSkillsSharedView'], (s) =>
    Boolean(s.pendingSkillShareId || s.pendingSkillsSharedView)
  )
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

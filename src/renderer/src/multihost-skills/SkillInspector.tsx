import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { WorkbenchPicker } from './WorkbenchPicker'
import { useSkillInspection, type InspectorProps } from './use-skill-inspection'
import { inspectorTabs } from './skill-inspection-types'
import { SkillFiles } from './SkillFiles'
import { SkillOverview } from './SkillOverview'
export type { Inspection, InspectorTab } from './use-skill-inspection'
export function SkillInspector(props: InspectorProps) {
  const model = useSkillInspection(props)
  const {
    t,
    name,
    tab,
    location,
    draft,
    error,
    notice,
    busy,
    confirmNormalize,
    setConfirmNormalize,
    pkg,
    agent,
    left,
    writeable,
    stale,
    work,
    normalize,
    listHosts,
    tabs,
    expanded,
    onExpand
  } = model
  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label={t('multihostSkills.inspector', 'Skill inspector')}
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <strong className="min-w-0 flex-1 truncate text-sm">{name}</strong>
        <WorkbenchPicker
          label={t('multihostSkills.copyHost', 'Package host')}
          value={location.host.id}
          options={listHosts}
          onChange={(hostId) => work({ hostId })}
        />
        <Button size="xs" variant="ghost" onClick={onExpand}>
          {expanded
            ? t('multihostSkills.showMatrix', 'Show matrix')
            : t('multihostSkills.expand', 'Expand')}
        </Button>
      </header>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const tab = inspectorTabs.find((item) => item === value)
          if (tab) {
            work({ tab })
          }
        }}
      >
        <TabsList variant="line" size="sm" className="mx-2">
          {inspectorTabs.map((k) => (
            <TabsTrigger key={k} value={k}>
              {tabs[k]}
              {k === 'edit' && draft ? ' •' : ''}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div aria-live="polite" className="px-3 text-xs">
        {(error || pkg.error || left.error) && (
          <p role="alert" className="break-words py-1 text-destructive">
            {error || pkg.error || left.error}
          </p>
        )}
        {model.volatileDraft && (
          <p role="alert" className="text-destructive">
            {t(
              'multihostSkills.draftStorageUnavailable',
              'This draft is only in memory. Save it to the host before closing or reloading this window.'
            )}
          </p>
        )}
        {notice && <p>{notice}</p>}
        {stale && (
          <p role="alert">
            {t(
              'multihostSkills.staleDraft',
              'The host package changed. Your draft is retained. Compare the draft before replacing its base.'
            )}
          </p>
        )}
        {!location.host.reachable && (
          <p>{t('multihostSkills.offlineView', 'Offline · last read, read-only')}</p>
        )}
      </div>
      {tab === 'overview' ? <SkillOverview model={model} /> : <SkillFiles model={model} />}
      {confirmNormalize && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) {
              setConfirmNormalize(false)
            }
          }}
        >
          <DialogContent surface="security">
            <DialogHeader>
              <DialogTitle>{t('multihostSkills.normalize', 'Replace copy with link…')}</DialogTitle>
              <DialogDescription>
                {t(
                  'multihostSkills.normalizeHelp',
                  'A snapshot preserves the independent copy. This agent will read the canonical package.'
                )}
              </DialogDescription>
            </DialogHeader>
            <code>{agent?.path}</code>
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirmNormalize(false)} disabled={busy}>
                {t('multihostSkills.cancel', 'Cancel')}
              </Button>
              <Button disabled={!writeable || busy || !left.ready} onClick={normalize}>
                {t('multihostSkills.replaceLink', 'Replace with link')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}

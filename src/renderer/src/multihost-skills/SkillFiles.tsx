import { File, FolderTree } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { WorkbenchPicker } from './WorkbenchPicker'
import { WorkbenchSplit } from './WorkbenchSplit'
import { SkillDiff } from './SkillDiff'
import { comparisonSources } from './skill-inspection-types'
import { SkillDraftRebase } from './SkillDraftRebase'
import { SkillReview } from './SkillReview'
import type { SkillInspection } from './use-skill-inspection'
export function SkillFiles({ model }: { model: SkillInspection }) {
  const {
    t,
    name,
    tab,
    location,
    draft,
    setDraft,
    setSelectedFile,
    mode,
    setMode,
    setOtherId,
    newPath,
    setNewPath,
    adding,
    setAdding,
    busy,
    setConfirmNormalize,
    pkg,
    files,
    diff,
    forked,
    agent,
    otherHosts,
    other,
    left,
    leftPkg,
    paths,
    path,
    file,
    writeable,
    stale,
    work,
    editFile,
    save,
    sources,
    noteKey
  } = model
  const editor =
    file?.encoding === 'utf8' ? (
      <Textarea
        aria-label={path}
        spellCheck={false}
        variant="cell"
        className="min-h-44 flex-1"
        value={file.content}
        readOnly={!writeable || busy || Boolean(stale)}
        onChange={(e) => editFile({ ...file, content: e.target.value })}
      />
    ) : null
  const preview =
    file?.encoding === 'utf8' ? (
      <div className="scrollbar-editor min-h-0 flex-1 overflow-auto p-3">
        {/\.md$/i.test(path) ? (
          <CommentMarkdown content={file.content} unknownHtmlAsText />
        ) : (
          <pre className="whitespace-pre-wrap font-mono text-xs">{file.content}</pre>
        )}
      </div>
    ) : null
  return (
    <>
      <div className="scrollbar-sleek flex max-h-36 shrink-0 flex-wrap items-center gap-2 overflow-auto border-b px-3 py-2">
        {tab === 'diff' && (
          <>
            <WorkbenchPicker
              label={t('multihostSkills.compare', 'Compare')}
              value={diff}
              options={comparisonSources.map((value) => ({
                value,
                label: sources[value],
                disabled:
                  (value === 'head' && location.scope !== 'project') ||
                  (value === 'agent' && !forked.some((p) => p !== model.independent)) ||
                  (value === 'host' && !otherHosts.length)
              }))}
              onChange={(value) => {
                const diff = comparisonSources.find((item) => item === value)
                if (diff) {
                  work({ diff, agent: diff === 'agent' ? agent?.agent : undefined })
                }
              }}
            />
            {diff === 'host' && (
              <WorkbenchPicker
                label={t('multihostSkills.compareHost', 'Comparison host')}
                value={other?.host.id ?? ''}
                options={otherHosts.map((l) => ({ value: l.host.id, label: l.host.label }))}
                onChange={setOtherId}
              />
            )}
            {diff === 'agent' && (
              <WorkbenchPicker
                label={t('multihostSkills.agentCopy', 'Agent copy')}
                value={agent?.agent ?? ''}
                options={forked
                  .filter((p) => p !== model.independent)
                  .map((p) => ({ value: p.agent, label: p.label }))}
                onChange={(v) => work({ agent: v })}
              />
            )}
          </>
        )}
        {tab === 'edit' && (
          <>
            <WorkbenchPicker
              label={t('multihostSkills.editorLayout', 'Editor layout')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'source', label: t('multihostSkills.source', 'Source') },
                { value: 'split', label: t('multihostSkills.split', 'Split') },
                { value: 'preview', label: t('multihostSkills.preview', 'Preview') }
              ]}
            />
            {file?.encoding === 'utf8' && (
              <label className="flex items-center gap-1 text-xs">
                <Checkbox
                  checked={file.executable}
                  disabled={!writeable || busy || Boolean(stale)}
                  onCheckedChange={(v) => editFile({ ...file, executable: v === true })}
                />
                {t('multihostSkills.executable', 'Executable')}
              </label>
            )}
          </>
        )}
        {(tab === 'diff' || tab === 'edit') && (
          <Button
            size="xs"
            disabled={!draft || !writeable || Boolean(stale) || busy}
            onClick={save}
          >
            {t('multihostSkills.save', 'Save to host')}
          </Button>
        )}
        {draft && tab === 'edit' && (
          <Button size="xs" variant="outline" onClick={() => work({ tab: 'diff', diff: 'draft' })}>
            {t('multihostSkills.reviewDraft', 'Review draft')}
          </Button>
        )}
        {diff === 'draft' && tab === 'diff' && stale && draft && pkg.data && (
          <SkillDraftRebase
            key={pkg.data.version}
            current={pkg.data}
            draft={draft}
            setDraft={setDraft}
            location={location}
            disabled={!writeable || busy}
          />
        )}
        {tab === 'diff' && diff === 'agent' && agent && (
          <Button
            size="xs"
            variant="outline"
            disabled={
              !writeable ||
              agent.state !== 'copy' ||
              !!model.independent ||
              !left.ready ||
              !left.data?.version ||
              !pkg.data?.version ||
              !!draft ||
              busy
            }
            onClick={() => setConfirmNormalize(true)}
          >
            {t('multihostSkills.normalize', 'Replace copy with link…')}
          </Button>
        )}
      </div>
      <WorkbenchSplit
        id="file-tree"
        label={t('multihostSkills.resizeTree', 'Resize file tree')}
        initial={0.23}
        left={
          <div className="scrollbar-sleek min-h-0 flex-1 overflow-auto p-1">
            <div className="flex items-center gap-1 px-1 py-2 text-xs text-muted-foreground">
              <FolderTree className="size-3.5" />
              {t('multihostSkills.files', 'Files')}
            </div>
            {paths.map((p) => (
              <button
                key={p}
                data-current={p === path}
                className="flex w-full items-center gap-1 rounded-sm p-1 text-left font-mono text-xs hover:bg-accent data-[current=true]:bg-accent"
                title={p}
                onClick={() => setSelectedFile(p)}
              >
                <File className="size-3 shrink-0" />
                <span className="truncate">{p}</span>
              </button>
            ))}
            {tab === 'edit' && (
              <Button
                size="xs"
                variant="ghost"
                disabled={!writeable || busy || !!stale}
                onClick={() => setAdding(!adding)}
              >
                {t('multihostSkills.addFile', 'Add file')}
              </Button>
            )}
            {adding && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const p = newPath.trim()
                  if (!p || files.some((f) => f.path === p)) {
                    return
                  }
                  editFile({ path: p, encoding: 'utf8', content: '', executable: false }, p)
                  setSelectedFile(p)
                  setNewPath('')
                  setAdding(false)
                }}
              >
                <Input
                  autoFocus
                  aria-label={t('multihostSkills.relativePath', 'Relative path')}
                  value={newPath}
                  onChange={(e) => setNewPath(e.target.value)}
                />
                <Button type="submit" size="xs">
                  {t('multihostSkills.add', 'Add')}
                </Button>
              </form>
            )}
          </div>
        }
        right={
          <div className="scrollbar-editor flex min-h-0 flex-1 flex-col overflow-auto">
            {tab === 'edit' ? (
              file?.encoding === 'base64' ? (
                <p className="p-3 text-xs">{t('multihostSkills.binary', 'Binary file')}</p>
              ) : file ? (
                mode === 'split' ? (
                  <WorkbenchSplit
                    id="preview"
                    label={t('multihostSkills.resizePreview', 'Resize source and preview')}
                    initial={0.5}
                    left={editor}
                    right={preview}
                  />
                ) : mode === 'preview' ? (
                  preview
                ) : (
                  editor
                )
              ) : (
                <p className="p-3 text-xs">{t('multihostSkills.noFile', 'No file selected.')}</p>
              )
            ) : tab === 'review' ? (
              file ? (
                <SkillReview
                  key={JSON.stringify([noteKey, file.path])}
                  agentLabel={model.independent?.label}
                  noteKey={noteKey}
                  location={location}
                  name={name}
                  file={file}
                  version={pkg.data?.version ?? null}
                />
              ) : null
            ) : leftPkg && (diff !== 'host' || other) && path ? (
              <div className="flex min-h-0 flex-1 flex-col p-2">
                <SkillDiff
                  key={path + diff + (other?.host.id ?? '')}
                  leftLabel={
                    diff === 'host'
                      ? (other?.host.label ?? '')
                      : diff === 'agent'
                        ? (agent?.label ?? '')
                        : diff === 'draft'
                          ? location.host.label
                          : sources.head
                  }
                  rightLabel={[
                    model.independent?.label,
                    draft ? t('multihostSkills.draft', 'Unsaved draft') : location.host.label
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  left={leftPkg.files.find((f) => f.path === path)}
                  right={file}
                  path={path}
                  noteKey={noteKey}
                  version={pkg.data?.version ?? null}
                  onTake={
                    writeable && !busy && !stale && (diff === 'draft' || left.ready)
                      ? (f) => editFile(f)
                      : undefined
                  }
                  onSave={save}
                  onReview={() => work({ tab: 'review' })}
                />
              </div>
            ) : (
              <p className="p-3 text-xs">
                {t('multihostSkills.noComparison', 'Choose an available comparison source.')}
              </p>
            )}
          </div>
        }
      />
    </>
  )
}

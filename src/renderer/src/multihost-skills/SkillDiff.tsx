import { Suspense, useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DiffViewer } from '@/components/editor/editor-lazy-views'
import {
  disposeUnattachedMonacoModelsByPathPrefixes,
  forgetDiffViewerModelPaths,
  getDiffViewerMonacoModelPathPrefixes
} from '@/components/editor/diff/monaco-view/diff-monaco-model-disposal'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import type { WorkbenchFile } from '../../../shared/multihost-skills/workbench-contract'
import { readWorkbenchState, writeWorkbenchState, type SkillNote } from './skill-workbench-state'

function disposeSkillDiff(modelKey: string) {
  const { originalModelPathPrefix, modifiedModelPathPrefix } =
    getDiffViewerMonacoModelPathPrefixes(modelKey)
  forgetDiffViewerModelPaths(modelKey)
  void import('@/lib/editor/monaco/monaco-setup').then(({ monaco }) =>
    disposeUnattachedMonacoModelsByPathPrefixes(monaco, [
      originalModelPathPrefix,
      modifiedModelPathPrefix
    ])
  )
}

export function SkillDiff({
  left,
  right,
  leftLabel,
  rightLabel,
  path,
  noteKey,
  version,
  onTake,
  onReview,
  onSave
}: {
  left?: WorkbenchFile
  right?: WorkbenchFile
  leftLabel: string
  rightLabel: string
  path: string
  noteKey?: string
  version: string | null
  onTake?: (file: WorkbenchFile | undefined) => void
  onReview?: () => void
  onSave?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [inline, setInline] = useState(false)
  const modelKey = `skills/${useId()}/${encodeURIComponent(path)}`
  const binary = left?.encoding === 'base64' || right?.encoding === 'base64'
  useEffect(() => {
    if (binary) {
      return
    }
    return () => {
      disposeSkillDiff(modelKey)
    }
  }, [binary, modelKey])
  const changed =
    left?.content !== right?.content ||
    left?.encoding !== right?.encoding ||
    left?.executable !== right?.executable
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong className="truncate">{leftLabel}</strong>
        <span aria-hidden>→</span>
        <strong className="truncate">{rightLabel}</strong>
        <Button size="xs" variant="outline" onClick={() => setInline(!inline)}>
          {inline
            ? t('multihostSkills.sideBySide', 'Side by side')
            : t('multihostSkills.inline', 'Inline diff')}
        </Button>
        {onTake && (
          <Button size="xs" variant="outline" disabled={!changed} onClick={() => onTake(left)}>
            {t('multihostSkills.takeFile', 'Use left file in draft')}
          </Button>
        )}
      </div>
      {Boolean(left?.executable) !== Boolean(right?.executable) && (
        <p className="text-xs text-muted-foreground">
          {right?.executable
            ? t('multihostSkills.executableAdded', 'Executable permission added')
            : t('multihostSkills.executableRemoved', 'Executable permission removed')}
        </p>
      )}
      {binary ? (
        <p className="text-xs text-muted-foreground">
          {t('multihostSkills.binary', 'Binary file')}
        </p>
      ) : (
        <div className="flex min-h-48 flex-1 flex-col overflow-hidden rounded-md border">
          <Suspense
            fallback={<p className="p-2 text-xs">{t('multihostSkills.loading', 'Loading…')}</p>}
          >
            <DiffViewer
              key={modelKey + Boolean(onTake)}
              modelKey={modelKey}
              sideBySide={!inline}
              useInlineViewWhenSpaceIsLimited={false}
              originalContent={left?.content ?? ''}
              modifiedContent={right?.content ?? ''}
              filePath={path}
              relativePath={path}
              language={/\.md$/i.test(path) ? 'markdown' : 'plaintext'}
              editable={!!onTake}
              onSave={onSave}
              onContentChange={
                onTake
                  ? (content) => {
                      const file = right ?? left
                      if (file) {
                        const bom =
                          file.content.charCodeAt(0) === 0xfeff && content.charCodeAt(0) !== 0xfeff
                            ? '\ufeff'
                            : ''
                        onTake({ ...file, content: bom + content })
                      }
                    }
                  : undefined
              }
              onAddLineComment={
                onReview && noteKey
                  ? async ({ lineNumber, startLine, body }) => {
                      const line = startLine ?? lineNumber
                      const quote = (right?.content ?? '')
                        .split(/\r?\n/)
                        .slice(line - 1, lineNumber)
                        .join('\n')
                      writeWorkbenchState(noteKey, [
                        ...readWorkbenchState<SkillNote[]>(noteKey, []),
                        {
                          id: createNonSecureContextUuid(),
                          path,
                          line,
                          endLine: lineNumber,
                          quote,
                          comment: body,
                          source: rightLabel,
                          version
                        }
                      ])
                      onReview()
                      return true
                    }
                  : undefined
              }
            />
          </Suspense>
        </div>
      )}
    </div>
  )
}

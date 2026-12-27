import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Hash } from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'
import { jumpTargets } from './jump-targets'

export function JumpDialog({
  headings,
  activeId,
  group,
  all,
  current,
  titleOf,
  onHeading,
  onDocument,
  onClose
}: {
  /** None when only a document is looked for. */
  headings: readonly MarkdownTocItem[]
  /** The one that is read, which is chosen to begin with. */
  activeId?: string
  /** The documents that are read together, in their order, and all that there are. */
  group: readonly MarkdownDocument[]
  all: readonly MarkdownDocument[]
  /** The path of the one that is open. */
  current: string
  /** What a document calls itself, where that is known. */
  titleOf?: (document: MarkdownDocument) => string | undefined
  onHeading: (id: string) => void
  onDocument: (document: MarkdownDocument) => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const targets = useMemo(
    () =>
      jumpTargets(
        query,
        headings,
        group.filter(({ relativePath }) => relativePath !== current),
        all.filter(({ relativePath }) => relativePath !== current),
        { activeId, titleOf }
      ),
    [query, headings, group, all, current, activeId, titleOf]
  )
  const [chosen, setChosen] = useState(activeId ? `heading:${activeId}` : undefined)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The list itself only brings what is chosen into sight, a moment later.
    const centered = requestAnimationFrame(() =>
      list.current
        ?.querySelector('[cmdk-item][aria-selected="true"]')
        ?.scrollIntoView({ block: 'center' })
    )
    return () => cancelAnimationFrame(centered)
  }, [])
  const isSearching = query.trim() !== ''
  const topLevel = Math.min(...headings.map(({ level }) => level))
  const hasDocuments = group.length > 1 || all.length > 1
  const documents = (title: string, found: readonly MarkdownDocument[]): React.ReactNode =>
    found.length > 0 ? (
      <CommandGroup heading={title}>
        {found.map((document) => (
          <CommandItem
            key={document.relativePath}
            value={`document:${document.relativePath}`}
            onSelect={() => {
              onClose()
              onDocument(document)
            }}
          >
            <FileText className="size-4 text-muted-foreground" />
            <span className="truncate">{titleOf?.(document) ?? document.name}</span>
            <span className="ml-auto max-w-[45%] shrink-0 truncate pl-3 text-xs text-muted-foreground">
              {document.relativePath}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    ) : null
  return (
    <CommandDialog
      open
      onOpenChange={(isOpen) => !isOpen && onClose()}
      title={t('markdownReader.jump.title', 'Go to a heading or a document')}
      description={t(
        'markdownReader.jump.description',
        'Headings of this document, then documents of the workspace'
      )}
      contentClassName="top-[12vh] w-[min(560px,90vw)]"
      shouldFilter={false}
      commandProps={{ loop: true, value: chosen, onValueChange: setChosen }}
    >
      <div className="markdown-reader-jump">
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder={
            headings.length === 0
              ? t('markdownReader.jump.placeholderDocuments', 'Open a document')
              : hasDocuments
                ? t('markdownReader.jump.placeholder', 'Go to a heading or a document…')
                : t('markdownReader.jump.placeholderHeadings', 'Go to a heading')
          }
        />
        <CommandList ref={list}>
          <CommandEmpty>
            {isSearching
              ? t('markdownReader.jump.noneFor', 'Nothing found for “{{query}}”', {
                  query: query.trim()
                })
              : t('markdownReader.jump.empty', 'There are no other headings or documents here')}
          </CommandEmpty>
          {targets.headings.length > 0 ? (
            <CommandGroup heading={t('markdownReader.jump.headings', 'In this document')}>
              {targets.headings.map((heading) => (
                <CommandItem
                  key={heading.id}
                  value={`heading:${heading.id}`}
                  // What is found is out of its order, where a step in says nothing.
                  style={
                    isSearching ? undefined : { paddingLeft: 10 + (heading.level - topLevel) * 16 }
                  }
                  onSelect={() => {
                    onClose()
                    onHeading(heading.id)
                  }}
                >
                  <Hash className="size-4 text-muted-foreground" />
                  <span className="truncate">{heading.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {documents(t('markdownReader.jump.group', 'Read together'), targets.group)}
          {documents(t('markdownReader.jump.others', 'Elsewhere in the workspace'), targets.others)}
        </CommandList>
      </div>
    </CommandDialog>
  )
}

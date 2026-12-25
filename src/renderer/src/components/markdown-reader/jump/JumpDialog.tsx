import { useMemo, useState } from 'react'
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
import { parentFolder } from '../documents/document-group'
import { jumpTargets } from './jump-targets'

export function JumpDialog({
  headings,
  group,
  all,
  current,
  onHeading,
  onDocument,
  onClose
}: {
  headings: readonly MarkdownTocItem[]
  /** The documents that are read together, in their order, and all that there are. */
  group: readonly MarkdownDocument[]
  all: readonly MarkdownDocument[]
  /** The path of the one that is open. */
  current: string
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
        all.filter(({ relativePath }) => relativePath !== current)
      ),
    [query, headings, group, all, current]
  )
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
            <span className="truncate">{document.name}</span>
            <span className="ml-auto min-w-0 truncate pl-3 text-xs text-muted-foreground">
              {parentFolder(document.relativePath)}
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
      shouldFilter={false}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={t('markdownReader.jump.placeholder', 'Go to a heading or a document…')}
      />
      <CommandList>
        <CommandEmpty>{t('markdownReader.jump.none', 'Nothing found')}</CommandEmpty>
        {targets.headings.length > 0 ? (
          <CommandGroup heading={t('markdownReader.jump.headings', 'In this document')}>
            {targets.headings.map((heading) => (
              <CommandItem
                key={heading.id}
                value={`heading:${heading.id}`}
                onSelect={() => {
                  onClose()
                  onHeading(heading.id)
                }}
              >
                <Hash className="size-4 text-muted-foreground" />
                <span className="truncate" style={{ paddingLeft: (heading.level - 1) * 10 }}>
                  {heading.title}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {documents(t('markdownReader.jump.group', 'Read together'), targets.group)}
        {documents(t('markdownReader.jump.others', 'Elsewhere in the workspace'), targets.others)}
      </CommandList>
    </CommandDialog>
  )
}

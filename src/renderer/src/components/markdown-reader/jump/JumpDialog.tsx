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
import { useReaderDocument } from '../reader-document'
import { jumpTargets } from './jump-targets'

export function JumpDialog({
  headings,
  onHeading,
  onClose
}: {
  headings: readonly MarkdownTocItem[]
  onHeading: (id: string) => void
  onClose: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const reader = useReaderDocument()
  const [query, setQuery] = useState('')
  const group = reader?.group.inOrder
  const all = reader?.documents
  const current = reader?.file.relativePath
  const targets = useMemo(
    () =>
      jumpTargets(
        query,
        headings,
        (group ?? []).filter(({ relativePath }) => relativePath !== current),
        (all ?? []).filter(({ relativePath }) => relativePath !== current)
      ),
    [query, headings, group, all, current]
  )
  if (!reader) {
    return null
  }
  const documents = (title: string, found: readonly MarkdownDocument[]): React.ReactNode =>
    found.length > 0 ? (
      <CommandGroup heading={title}>
        {found.map((document) => (
          <CommandItem
            key={document.relativePath}
            value={`document:${document.relativePath}`}
            onSelect={() => {
              onClose()
              reader.open(document, 'here')
            }}
          >
            <FileText />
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
                <Hash />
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

import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import { formatKeybindingList } from '../../../../../../shared/keybindings/formatting'
import type { MarkdownPreviewFoundation } from '../surface/use-markdown-preview-foundation'
import type { MarkdownPreviewViewport } from '../viewport/use-markdown-preview-viewport'

export function MarkdownPreviewSearchBar({
  searchFailed = false,
  searchPending = false,
  searchTruncated = false,
  foundation,
  viewport
}: {
  searchFailed?: boolean
  searchPending?: boolean
  searchTruncated?: boolean
  foundation: MarkdownPreviewFoundation
  viewport: MarkdownPreviewViewport
}): React.JSX.Element {
  const t = useTranslate()
  const { rootRef, setSearchInputElement, query, setQuery, matchCount, activeMatchIndex } =
    foundation
  const { searchText, setSearchText, stepSearch, closeSearch } = viewport
  const label = t('markdownReader.page.find', 'Find in the document')
  const withKeys = (name: string, keys: string): string =>
    `${name} (${formatKeybindingList([keys], getShortcutPlatform())})`
  const status = (): string | null => {
    if (!query.trim()) {
      return null
    }
    if (searchFailed) {
      return t('editor.markdownPreview.searchFailed', 'Search could not finish. Try again.')
    }
    if (searchPending) {
      return t('editor.markdownPreview.searching', 'Searching…')
    }
    return matchCount === 0
      ? t('markdownReader.page.nothingFound', 'No results')
      : `${activeMatchIndex + 1}/${matchCount}${searchTruncated ? ' +' : ''}`
  }

  return (
    <div
      role="search"
      className="markdown-preview-search"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <label className="markdown-preview-search-field">
        <Search aria-hidden />
        <ImeInput
          ref={setSearchInputElement}
          value={searchText}
          onChange={({ target, nativeEvent }) => {
            setSearchText(target.value)
            // Letters that are still turned into a word are no word to look for.
            if (!(nativeEvent instanceof InputEvent && nativeEvent.isComposing)) {
              setQuery(target.value)
            }
          }}
          onCompositionEnd={({ currentTarget }) => setQuery(currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              stepSearch(event.shiftKey ? -1 : 1)
            } else if (event.key === 'Escape') {
              event.preventDefault()
              closeSearch()
              rootRef.current?.focus()
            }
          }}
          placeholder={label}
          aria-label={label}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="markdown-preview-search-input"
        />
      </label>
      <div role="status" className="markdown-preview-search-status">
        {status()}
      </div>
      <div className="markdown-preview-search-divider" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => stepSearch(-1)}
        disabled={matchCount === 0}
        title={withKeys(t('markdownReader.page.previousMatch', 'Previous match'), 'Mod+Shift+G')}
        aria-label={t('markdownReader.page.previousMatch', 'Previous match')}
        className="rounded-full text-foreground/80 disabled:text-foreground/50"
      >
        <ChevronUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => stepSearch(1)}
        disabled={matchCount === 0}
        title={withKeys(t('markdownReader.page.nextMatch', 'Next match'), 'Mod+G')}
        aria-label={t('markdownReader.page.nextMatch', 'Next match')}
        className="rounded-full text-foreground/80 disabled:text-foreground/50"
      >
        <ChevronDown />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={closeSearch}
        title={withKeys(t('markdownReader.page.closeFind', 'Close find'), 'Escape')}
        aria-label={t('markdownReader.page.closeFind', 'Close find')}
        className="rounded-full text-foreground/80"
      >
        <X />
      </Button>
    </div>
  )
}

import { keybindingMatchesAction } from '../../../../../../shared/keybindings/matching'
import { revealMarkdownNavigationDetails } from '../../markdown/navigation/markdown-navigation-details'
import type { KeybindingOverrides } from '../../../../../../shared/keybindings/types'
import { SEARCH_LINE_TAGS } from '../../../markdown-reader/find/search-lines'
import {
  createDomTextSearchHighlights,
  findDomTextSearchRanges,
  type DomTextSearchInstance,
  type DomTextSearchScope
} from '../../../../lib/text-search/dom-text-search-highlights'
import { inDocument } from '../../../markdown-reader/find/match-order'
import {
  clearMatchPads,
  isMatchInView,
  padActiveMatch,
  padMatches
} from '../../../markdown-reader/find/match-pads'

export function isMarkdownPreviewFindShortcut(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  platform: NodeJS.Platform,
  keybindings?: KeybindingOverrides
): boolean {
  return keybindingMatchesAction('editor.find', event, platform, keybindings)
}

export function isMarkdownPreviewReplaceShortcut(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  platform: NodeJS.Platform,
  keybindings?: KeybindingOverrides
): boolean {
  return keybindingMatchesAction('editor.replace', event, platform, keybindings)
}

// Paint CSS highlights without mutating React-owned DOM; names must match markdown-preview.css selectors.
const previewHighlights = createDomTextSearchHighlights({
  match: 'markdown-preview-search-match',
  active: 'markdown-preview-search-active-match'
})

/** Per-preview identity for the highlight maps; only compared by reference. */
export type MarkdownPreviewSearchInstance = DomTextSearchInstance

/** The document worker counts long documents with the same options. */
const MATCHING = { matchOptions: { foldFinalSigma: true } } satisfies DomTextSearchScope

/** The last two are the words of drawings. */
const LINES = [...SEARCH_LINE_TAGS, 'text', 'foreignObject'].join()
/** Not to be read, such as the formula that is there again for a screen reader. */
const UNSEEN = 'style,script,title,desc,.katex-mathml,.orca-removed'

/** What a reader writes around the text, like its length, is not in the document. */
const PREVIEW_SCOPE: DomTextSearchScope = {
  ...MATCHING,
  rejectElement: (element) =>
    element.closest(UNSEEN) !== null ||
    (element.closest('.markdown-reader [data-orca-export-hide]') !== null &&
      element.closest('.markdown-reader-properties') === null),
  blockSelector: LINES,
  withDrawings: true
}

const DOCUMENT_ONLY_SCOPE: DomTextSearchScope = {
  ...MATCHING,
  rejectElement: (element) =>
    element.closest(
      `${UNSEEN},.markdown-annotation-controls,[data-orca-export-hide],.code-block-copy-btn,.mermaid-block`
    ) !== null,
  blockSelector: LINES
}

/** A shared page also finds what is in the properties of the document. */
const SHARED_PAGE_SCOPE: DomTextSearchScope = {
  ...MATCHING,
  rejectElement: (element) =>
    element.closest(UNSEEN) !== null ||
    (element.closest('.share-properties') === null &&
      element.closest('[data-orca-export-hide],[data-share-comment-chrome]') !== null),
  blockSelector: LINES,
  withDrawings: true
}

export function clearMarkdownPreviewSearchHighlights(
  instanceId: MarkdownPreviewSearchInstance
): void {
  previewHighlights.clear(instanceId)
  clearMatchPads(instanceId)
}

export function applyMarkdownPreviewSearchHighlights(
  instanceId: MarkdownPreviewSearchInstance,
  root: HTMLElement,
  query: string,
  options: { documentOnly?: boolean; isSharedPage?: boolean } = {}
): Range[] {
  const ranges = findDomTextSearchRanges(
    root,
    query,
    options.isSharedPage
      ? SHARED_PAGE_SCOPE
      : options.documentOnly
        ? DOCUMENT_ONLY_SCOPE
        : PREVIEW_SCOPE
  )
  previewHighlights.setMatches(instanceId, ranges)
  padMatches(instanceId, root, ranges)
  return ranges
}

export function setActiveMarkdownPreviewSearchMatch(
  instanceId: MarkdownPreviewSearchInstance,
  matches: readonly Range[],
  activeIndex: number,
  options: { scrollIntoView?: boolean } = {}
): void {
  const active = activeIndex >= 0 ? matches[activeIndex] : undefined
  const at = active && inDocument(active.startContainer)
  const shown = at instanceof HTMLElement ? at : at?.parentElement
  if (shown) {
    revealMarkdownNavigationDetails(shown)
  }
  previewHighlights.setActive(instanceId, active)
  padActiveMatch(instanceId, active)

  if (active && options.scrollIntoView !== false && !isMatchInView(active)) {
    active.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
}

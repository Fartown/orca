import { normalizeMarkdownAnchorText } from '@/components/markdown-review-anchor-recovery/markdown-review-anchor-document'
import { sliceAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'

/** As much of a text as a comment on a shared page may quote. */
const LONGEST_QUOTE = 2000

export const shortQuote = (source: string): string =>
  sliceAtCodeUnitLimit(source, LONGEST_QUOTE).trim()

/** By which a comment is found again: sources that differ only in their spaces and lines are alike. */
export const quoteOfSource = (source: string): string =>
  normalizeMarkdownAnchorText(shortQuote(source))

import { forEachWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'
import { PAGE_BLOCK, pageTexts } from './page-blocks'

/** Each page that is started for this alone takes as much memory as a tab. */
const AT_ONCE = 4

/** In a copy of a document made for export, puts each page as it looks now where its frame was. */
export async function putPagesOnPaper(onScreen: Element, copy: Element): Promise<void> {
  const blocks = Array.from(onScreen.querySelectorAll(PAGE_BLOCK))
  if (blocks.length === 0) {
    return
  }
  const copies = Array.from(copy.querySelectorAll(PAGE_BLOCK))
  for (const block of copies) {
    // The editor has a page's source above it, out of sight.
    block
      .closest('.rich-markdown-code-block-wrapper')
      ?.querySelectorAll(':scope > pre, :scope > select')
      .forEach((source) => source.remove())
  }
  const { pageOnPaper } = await import('./page-on-paper')
  await forEachWithConcurrency(blocks, AT_ONCE, async (block, index) =>
    copies[index]?.replaceWith(await pageOnPaper(block, pageTexts.get(block)))
  )
}

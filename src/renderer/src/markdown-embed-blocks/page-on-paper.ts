import { readNativeChatVisualTheme } from '@/components/native-chat/media/visuals/use-native-chat-visual-theme'
import { translate } from '@/i18n/i18n'
import type { HtmlBoxSnapshot } from '../../../shared/markdown-embed-blocks/html-box-messages'
import type { NativeChatVisualTheme } from '../../../shared/native-chat/visuals/native-chat-visual-theme'
import { startHtmlBoxRun, type HtmlBoxRun } from './html-box-run'
import { htmlBoxIn } from './html-box-runs'
import type { PageText } from './page-blocks'
import { PAPER_WIDTH, sheetsOf } from './page-sheets'
import { isDocumentDark } from './use-document-dark-mode'

const STARTS_WITHIN_MS = 8_000
const CHANGES_COLOURS_IN_MS = 400

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The light colours Orca comes with, whatever theme the window wears. */
function paperTheme(): NativeChatVisualTheme {
  const sample = document.createElement('div')
  sample.dataset.nativeChatScheme = 'light'
  const wear = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSLayerBlockRule) {
        wear(rule.cssRules)
      } else if (rule instanceof CSSStyleRule && /(^|,)\s*:root\s*(,|$)/.test(rule.selectorText)) {
        for (const name of rule.style) {
          if (name.startsWith('--')) {
            sample.style.setProperty(name, rule.style.getPropertyValue(name))
          }
        }
      }
    }
  }
  for (const sheet of document.styleSheets) {
    wear(sheet.cssRules)
  }
  document.body.append(sample)
  try {
    return readNativeChatVisualTheme(sample)
  } finally {
    sample.remove()
  }
}

/** The page the reader has worked in, as they left it. */
async function takeAsItIs(run: HtmlBoxRun, block: Element): Promise<HtmlBoxSnapshot | null> {
  const paper = paperTheme()
  if (!isDocumentDark()) {
    return run.snapshot(paper)
  }
  const { resting } = run
  run.rest(false)
  run.wear(paper)
  await wait(CHANGES_COLOURS_IN_MS)
  try {
    return await run.snapshot(paper)
  } finally {
    run.wear(readNativeChatVisualTheme(block))
    run.rest(resting)
  }
}

const shown = (run: HtmlBoxRun): Promise<boolean> =>
  new Promise((resolve) => {
    const look = (): void => {
      if (run.state().phase === 'shown') {
        resolve(true)
      }
    }
    run.subscribe(look)
    look()
    setTimeout(resolve, STARTS_WITHIN_MS, false)
  })

/** A run for this alone: in light colours from the start, and whole, so nothing waits to be scrolled to. */
async function takeAfresh(source: string, width: number): Promise<HtmlBoxSnapshot | null> {
  const paper = paperTheme()
  const run = startHtmlBoxRun(source, paper, {})
  const stage = document.createElement('div')
  stage.inert = true
  // The browser draws only what is in the window; nobody sees it there.
  stage.style.cssText = 'position:fixed;top:0;left:0;z-index:-1;opacity:0;transform-origin:0 0'
  const fit = (): void => {
    const height = run.state().height ?? (width * 9) / 16
    stage.style.width = `${width}px`
    stage.style.height = `${height}px`
    stage.style.scale = `${Math.min(1, window.innerWidth / width, window.innerHeight / height)}`
  }
  fit()
  run.subscribe(fit)
  stage.append(run.frame)
  document.body.append(stage)
  try {
    return (await shown(run)) ? await run.snapshot(paper, true) : null
  } finally {
    run.close()
    stage.remove()
  }
}

/** What stands on paper for the page in `block`: the page as it looks, or a line that says it is missing. */
export async function pageOnPaper(
  block: Element,
  text: PageText | undefined
): Promise<HTMLElement> {
  const run = htmlBoxIn(block)
  const source = typeof text === 'function' ? await text().catch(() => null) : text
  const page = run?.touched
    ? await takeAsItIs(run, block)
    : source?.trim()
      ? await takeAfresh(source, Math.max(block.clientWidth, PAPER_WIDTH))
      : null
  if (page) {
    return sheetsOf(page)
  }
  const note = document.createElement('p')
  note.style.color = '#57606a'
  note.textContent = translate(
    'markdownEmbedBlocks.pageNotExported',
    'A web page here could not be put into this document.'
  )
  return note
}

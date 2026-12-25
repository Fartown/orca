import { extractFrontMatter } from '../../../../../shared/markdown/markdown-front-matter'

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const WORD = /[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu
/** What is not read: drawings and pages in fences, tags, and where links go. */
const NOT_READ =
  /^(`{3,}|~{3,})(?:svg|mermaid|html-box|orca-html)[^\n]*\n[\s\S]*?^\1[^\n]*$|<[^>\n]+>|\]\([^)\n]*\)/gmu

const CHARACTERS_A_MINUTE = 400
const WORDS_A_MINUTE = 220

export function readingStats(content: string): { words: number; minutes: number } {
  const text = (extractFrontMatter(content)?.body ?? content).replace(NOT_READ, ' ')
  const characters = text.match(CJK)?.length ?? 0
  const words = text.replace(CJK, ' ').match(WORD)?.length ?? 0
  return {
    words: characters + words,
    minutes: Math.max(1, Math.round(characters / CHARACTERS_A_MINUTE + words / WORDS_A_MINUTE))
  }
}

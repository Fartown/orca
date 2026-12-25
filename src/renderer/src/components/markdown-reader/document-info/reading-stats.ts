import { extractFrontMatter } from '../../../../../shared/markdown/markdown-front-matter'

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const WORD = /[\p{L}\p{N}]+/gu
const FENCE = /^ *(`{3,}|~{3,}).*\n[\s\S]*?^ *\1.*$/gm
const TAG_OR_ADDRESS = /<[^>\n]+>|\]\([^)\n]*\)|https?:\/\/\S+/g

const WORDS_A_MINUTE = 400

/** Each CJK character is a word; code, tags and addresses are not read. */
export function readingStats(content: string): { words: number; minutes: number } {
  const text = (extractFrontMatter(content)?.body ?? content)
    .replace(FENCE, '')
    .replace(TAG_OR_ADDRESS, ' ')
    .replace(CJK, ' x ')
  const words = text.match(WORD)?.length ?? 0
  return { words, minutes: Math.max(1, Math.round(words / WORDS_A_MINUTE)) }
}

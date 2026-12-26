import { extractFrontMatter } from '../../../../../shared/markdown/markdown-front-matter'

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const WORD = /[\p{L}\p{N}]+/gu
const FENCE = /^ *(`{3,}|~{3,}).*\n[\s\S]*?^ *\1.*$/gm
const TAG_OR_ADDRESS = /<[^>\n]+>|\]\([^)\n]*\)|https?:\/\/\S+/g

/** Each CJK character is a word; code, tags and addresses are not read. */
export function wordCount(content: string): number {
  const text = (extractFrontMatter(content)?.body ?? content)
    .replace(FENCE, '')
    .replace(TAG_OR_ADDRESS, ' ')
    .replace(CJK, ' x ')
  return text.match(WORD)?.length ?? 0
}

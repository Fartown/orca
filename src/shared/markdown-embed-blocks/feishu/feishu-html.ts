import { hexToRgb } from '../../color/rgba-contrast'
import { escapeXml } from './board-svg-markup'
import { readTagAttributes } from './markdown-parts'

/** Feishu takes a color by its name or as `rgb()`. */
function readStyle(tag: string): string {
  return (readTagAttributes(tag).get('style') ?? '')
    .split(';')
    .flatMap((rule) => {
      const [, property, value] =
        /^\s*(color|background(?:-color)?)\s*:\s*(.+?)\s*$/i.exec(rule) ?? []
      if (!property) {
        return []
      }
      const color = /^#(?:[\da-f]{3}){1,2}$/i.test(value)
        ? `rgb(${hexToRgb(value).slice(0, 3).join(',')})`
        : value
      return [` ${/^c/i.test(property) ? 'text' : 'background'}-color="${escapeXml(color)}"`]
    })
    .join('')
}

/** XML on a line of its own. It starts as HTML does in Markdown, whatever its own first tag is. */
export const asFeishuBlock = (xml: string): string => `<div></div>${xml}`

/** HTML in the tags Feishu knows. It shows comments, drops a `div` and fails on a `source`. */
export const htmlForFeishu = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(\/?)ins\b[^>]*>/gi, '<$1u>')
    .replace(/<(\/?)(?:s|strike)(?=[\s>])[^>]*>/gi, '<$1del>')
    .replace(/<span\b[^>]*\sstyle=[^>]*>/gi, (tag) => `<span${readStyle(tag)}>`)
    .replace(/<\/?(?:div|picture)\b[^>]*>/gi, '')
    .replace(/<([bh]r)\b([^>]*?)\s*\/?>/gi, '<$1$2/>')
    .replace(/<source\b(?![^>]*\s(?:token|path)=)[^>]*>(?:\s*<\/source>)?/gi, '')
    .replace(/(<\/(?:a|b|code|del|em|i|span|strong|u)>)([ \t]+)(?=<\w)/gi, '$1<span>$2</span>')

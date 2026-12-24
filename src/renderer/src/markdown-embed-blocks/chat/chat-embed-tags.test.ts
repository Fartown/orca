import type { Nodes, Root } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { expect, it } from 'vitest'
import {
  splitMarkdownTopLevelBlocks,
  type MarkdownBlockSplit
} from '@/components/comment-markdown/markdown-top-level-blocks'
import { chatMarkdownRemarkPlugins } from '../../../../shared/markdown/chat-markdown-pipeline'

const parser = unified().use(remarkParse).use(chatMarkdownRemarkPlugins)

const read = (node: Nodes): string =>
  node.type === 'code'
    ? `[${node.lang}] ${node.value}`
    : 'children' in node
      ? `${node.type}(${node.children.map(read).join('|')})`
      : 'value' in node
        ? node.value
        : node.type

function blocks(source: string): string[] {
  const tree: Root = parser.parse(source)
  parser.runSync(tree, source)
  return tree.children.map(read)
}

/** The blocks of a message that arrives `step` characters at a time. */
function streamed(source: string, step: number): string[] {
  let split: MarkdownBlockSplit | null = null
  for (let end = step; end < source.length + step; end += step) {
    split = splitMarkdownTopLevelBlocks(source.slice(0, end), split, true, (part) =>
      parser.parse(part)
    )
  }
  return split?.blocks.flatMap(({ text }) => blocks(text)) ?? []
}

const PAGE = `<!doctype html>
<style>
  b { color: red }
</style>

<h3>标题</h3>

- 不是列表，也不是公式 $x$

<script>
let s = "[a]: b"

console.log(\`x\`)
</script>`

it('reads the same blocks from a reply as it arrives and from the whole of it', () => {
  const reply = `先说一句。\n\n1. 甲\n2. 乙\n\n<html5-block>\n${PAGE}\n</html5-block>\n\n后面的话。\n\n<whiteboard path="@./a.svg"/>`
  const expected = [
    'paragraph(先说一句。)',
    'list(listItem(paragraph(甲))|listItem(paragraph(乙)))',
    `[html-box] ${PAGE}`,
    'paragraph(后面的话。)',
    '[embed-file-svg] ./a.svg'
  ]
  expect(blocks(reply)).toEqual(expected)
  for (const step of [1, 3, 7, 40]) {
    expect(streamed(reply, step)).toEqual(expected)
  }
})

it('takes a page that is still being written for one block, and a name in a sentence for text', () => {
  expect(blocks(`看：\n\n<html5-block>\n${PAGE.slice(0, 60)}`)).toEqual([
    'paragraph(看：)',
    `[html-box] ${PAGE.slice(0, 60)}`
  ])
  expect(blocks('用 <html5-block> 标签。\n\n下一段。')).toEqual([
    'paragraph(用 |<html5-block>| 标签。)',
    'paragraph(下一段。)'
  ])
})

import type { Nodes } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { expect, it } from 'vitest'
import { remarkEmbedTags } from './remark-embed-tags'

/** Each block of the document: a tag as its language and text, anything else as its text. */
function blocks(source: string): string[] {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkEmbedTags)
  const tree = processor.parse(source)
  processor.runSync(tree)
  const read = (node: Nodes): string =>
    node.type === 'code'
      ? `[${node.lang}] ${node.value}`
      : 'children' in node
        ? `${node.type}(${node.children.map(read).join('|')})`
        : 'value' in node
          ? node.value
          : node.type
  return tree.children.map(read)
}

it('ends a tag where it ends, so the text after it is still read', () => {
  expect(
    blocks('<html5-block path="@./a.html"/>\nnext\n\n- one\n- <whiteboard path=b.svg/> two')
  ).toEqual([
    '[embed-file-html-box] ./a.html',
    'paragraph(next)',
    'list(listItem(paragraph(one))|listItem([embed-file-svg] b.svg|paragraph(two)))'
  ])
})

it('takes the content of a tag as it was written, whatever Markdown would make of it', () => {
  const page =
    '<!doctype html>\n<p>a &amp; b</p>\n\n```\n\n    # no heading\n<script>let x = "</b>"</script>'
  expect(blocks(`<html5-block>\n${page}\n</html5-block>\n\n# after`)).toEqual([
    `[html-box] ${page}`,
    'heading(after)'
  ])
  // A block that ends with the document, over several lines, once hung the parser.
  expect(
    blocks('> <whiteboard type="mermaid">\n> graph TD\n>\n>   A --&gt; B\n> </whiteboard>')
  ).toEqual(['blockquote([mermaid] graph TD\n\n  A --> B)'])
})

it('does not let a tag that was never closed hide the blocks after it', () => {
  expect(blocks('<whiteboard type="svg">\n\n- one\n\n> two')).toEqual([
    '<whiteboard type="svg">',
    'list(listItem(paragraph(one)))',
    'blockquote(paragraph(two))'
  ])
  expect(blocks('<html5-block path="a.html">\n\n- one\n\n<html5-block path="b.html"/>')).toEqual([
    '[embed-file-html-box] a.html',
    'list(listItem(paragraph(one)))',
    '[embed-file-html-box] b.html'
  ])
})

it('ends a page at its own closing tag, not at one a browser would not take for a tag', () => {
  const page = [
    '<!-- </html5-block> -->',
    '<style>b::after { content: "</html5-block>" }</style>',
    `<button title="</html5-block>" onclick='add("<html5-block>")'>it's</button>`,
    '<script>',
    'const example = `</scripts>',
    '</html5-block>',
    '`',
    '</script>'
  ].join('\n')
  expect(blocks(`<html5-block>\n${page}\n</html5-block>\n\n# after`)).toEqual([
    `[html-box] ${page}`,
    'heading(after)'
  ])
  // A script that is never closed takes the closing tag in for a browser, but not for the document.
  expect(blocks('<html5-block>\n<script>\nlet a = "</html5-block>"\n</html5-block>\n\nb')).toEqual([
    '[html-box] <script>\nlet a = "</html5-block>"',
    'paragraph(b)'
  ])
  expect(blocks(`<whiteboard type="mermaid">\nA[x <y it's] --> B\n</whiteboard>\n\ndon't`)).toEqual(
    ["[mermaid] A[x <y it's] --> B", "paragraph(don't)"]
  )
})

it('leaves tags written as code alone', () => {
  expect(
    blocks('`<html5-block path="a"/>`\n\n```html\n<whiteboard path="b"/>\n```\n\n\\<whiteboard/>')
  ).toEqual([
    'paragraph(<html5-block path="a"/>)',
    '[html] <whiteboard path="b"/>',
    'paragraph(<whiteboard/>)'
  ])
})

it('keeps a tag that is still in Feishu as it was written, and stands for one inside other HTML', () => {
  expect(blocks('<html5-block alt="x" data-ref="html5_1"></html5-block>')).toEqual([
    '[embed-in-feishu] <html5-block alt="x" data-ref="html5_1"></html5-block>'
  ])
  expect(blocks('<div>\n<whiteboard type="mermaid">A<B</whiteboard>\n</div>')).toEqual([
    '<div>\n<pre><code class="language-mermaid">A&lt;B</code></pre>\n</div>'
  ])
})

it("reads Feishu's mark for a file beside the document in the address of an image alone", () => {
  const tree = unified()
    .use(remarkParse)
    .use(remarkEmbedTags)
    .runSync(
      unified()
        .use(remarkParse)
        .parse('![a](@./a.png) ![b][b] ![c](@org/c.png) [d](@./d.md) [b]\n\n[b]: @../b.png')
    )
  expect(JSON.stringify(tree).match(/"url":"[^"]*"/g)).toEqual([
    '"url":"./a.png"',
    '"url":"../b.png"',
    '"url":"@org/c.png"',
    '"url":"@./d.md"',
    '"url":"@../b.png"'
  ])
})

it('leaves what is after a tag in other HTML on the line it was written on', () => {
  const written =
    '<table><td><whiteboard path="a.svg"/>\n1<html5-block path="b">\n</html5-block>\n2<whiteboard type="mermaid">\n\tgraph TD\n</whiteboard>\n3</td></table>'
  const starts = (text: string | undefined) =>
    text?.split('\n').map((line) => /^\d?/.exec(line)?.[0])
  expect(starts(blocks(written)[0])).toEqual(starts(written))
})

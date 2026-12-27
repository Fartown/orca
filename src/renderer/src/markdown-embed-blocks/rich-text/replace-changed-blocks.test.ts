// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { NodeView } from '@tiptap/pm/view'
import { afterEach, expect, it, vi } from 'vitest'
import { createRichMarkdownEditorCodec } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '@/components/editor/rich-markdown/raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '@/components/editor/rich-markdown/schema/rich-markdown-extensions'
import { getRichMarkdownSerializationDocument } from '@/components/editor/rich-markdown/schema/rich-markdown-trailing-paragraph'
import { replaceChangedBlocks } from './replace-changed-blocks'

const codec = createRichMarkdownEditorCodec()
const encoded = (source: string): string => encodeRawMarkdownHtmlForRichEditor(source, codec)
/** Like the app's, whose view of a code block shows any other one when it is told to. */
const anyCodeBlock = (): NodeView => {
  const dom = document.createElement('pre')
  return { dom, contentDOM: dom, update: ({ type }) => type.name === 'codeBlock' }
}
// An editor left open still reads the page after the test's page is gone.
const opened: Editor[] = []
afterEach(() => opened.splice(0).forEach((editor) => editor.destroy()))
function open(source: string): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createRichMarkdownExtensions({ codec }).map((extension) =>
      extension.name === 'codeBlock'
        ? extension.extend({ addNodeView: () => anyCodeBlock })
        : extension
    ),
    content: encoded(source),
    contentType: 'markdown'
  })
  opened.push(editor)
  // The first transaction puts the empty line to click at below the last block.
  editor.view.dispatch(editor.state.tr)
  return editor
}
const documentOf = (editor: Editor): unknown =>
  getRichMarkdownSerializationDocument(editor).toJSON()

const fence = (name: string): string => `\`\`\`html-box\n网页${name}\n\`\`\``
const indented = (block: string, by: string): string => block.replace(/^/gm, by)
const list = (...items: string[]): string =>
  items.map((item) => `- ${indented(item, '  ').trimStart()}`).join('\n')
const quote = (...blocks: string[]): string => indented(blocks.join('\n\n'), '> ')
const callout = (...blocks: string[]): string =>
  ['<callout emoji="💡">', ...blocks, '</callout>'].join('\n\n')
const text = (...blocks: string[]): string => `${blocks.join('\n\n')}\n`

const pagesOf = (editor: Editor): Map<string, Element> =>
  new Map(
    Array.from(editor.view.dom.querySelectorAll('pre'), (page) => [page.textContent ?? '', page])
  )

/** Has `editor` take over `source`, and says which of its pages are still the same elements. */
function takeOver(editor: Editor, source: string): string[] {
  const before = pagesOf(editor)
  replaceChangedBlocks(editor, encoded(source))
  expect(documentOf(editor)).toEqual(documentOf(open(source)))
  const after = pagesOf(editor)
  return Array.from(before.keys()).filter((name) => after.get(name) === before.get(name))
}

const [ONE, TWO, NEW] = ['一', '二', '新'].map(fence)

it.each([
  [
    'above both, and at the end',
    text('甲', ONE, '乙', TWO, '丙'),
    text('甲改', '新段', '## 新标题', NEW, ONE, '乙', TWO, '丙改', '丁')
  ],
  ['between them', text(ONE, TWO), text(ONE, '新段', NEW, '```js\n1\n```', TWO)],
  [
    'where much was before',
    text('一', '二', '三', '四', '五', '六', '七', ONE, TWO, '甲'),
    text(ONE, '新段', TWO, '甲改')
  ],
  [
    'in a list, a quote and a callout',
    text(list('甲', `乙\n\n${ONE}`, '丙'), quote('丁', callout('戊', TWO))),
    text(
      '新段',
      list('甲', '新项', `乙\n\n${ONE}`, '丙改'),
      quote('新句', '丁', callout(NEW, '戊', TWO, '己'))
    )
  ],
  [
    'in the item of a page, and the one above it goes',
    text(list('甲', `乙\n\n${ONE}`), callout('丙'), callout('丁', TWO)),
    text(list(`乙改\n\n${ONE}`), callout('丁改', TWO))
  ]
])('leaves the pages alone when text comes in %s', (_, before, after) => {
  expect(takeOver(open(before), after)).toEqual(['网页一', '网页二'])
})

it('knows which of two pages that are the same is gone by what is next to them', () => {
  const editor = open(text(ONE, '甲', ONE, '乙'))
  const [, second] = editor.view.dom.querySelectorAll('pre')
  takeOver(editor, text(ONE, '乙'))
  expect(Array.from(editor.view.dom.querySelectorAll('pre'))).toEqual([second])
  expect(editor.view.dom.querySelector('pre')).toBe(second)
})

it('ends up with the same document as one that was opened, whatever was changed', () => {
  let seed = 7
  const random = (below: number): number => {
    seed = (seed * 48271) % 2147483647
    return seed % below
  }
  let made = 0
  const block = (depth = 0): string => {
    const name = String((made += 1))
    const kinds = [
      () => `段落 ${name}`,
      () => `## 标题 ${name}`,
      () => fence(name),
      () => '---',
      () => `| 列 | ${name} |\n| --- | --- |\n| 1 | 2 |`,
      () => list(`项 ${name}`, block(depth + 1)),
      () => quote(block(depth + 1), block(depth + 1)),
      () => callout(block(depth + 1), block(depth + 1))
    ]
    return kinds[random(depth > 1 ? 4 : kinds.length)]()
  }
  let blocks = Array.from({ length: 6 }, () => block())
  const editor = open(text(...blocks))
  for (let round = 0; round < 60; round += 1) {
    for (let edits = random(4); edits >= 0; edits -= 1) {
      const at = random(blocks.length + 1)
      const [moved] = blocks.slice(random(blocks.length)).slice(0, 1)
      blocks = blocks.toSpliced(at, random(2), ...[[block()], [], moved ? [moved] : []][random(3)])
    }
    takeOver(editor, text('开头', ...blocks))
  }
})

it('lets the reader undo what they typed themselves, and nothing that came from elsewhere', () => {
  const editor = open(text('甲', ONE, '乙'))
  editor.commands.insertContentAt(2, '字')
  takeOver(editor, text('新段', '甲字', ONE, '乙改'))
  editor.commands.undo()
  expect(documentOf(editor)).toEqual(documentOf(open(text('新段', '甲', ONE, '乙改'))))

  editor.commands.insertContentAt(5, '字')
  takeOver(editor, text('新段', '重写', ONE, '乙改'))
  editor.commands.undo()
  expect(documentOf(editor)).toEqual(documentOf(open(text('新段', '重写', ONE, '乙改'))))
})

it('leaves what came from elsewhere when the reader undoes the lines around it', () => {
  const editor = open(text(list('甲', '乙')))
  const undoAll = (): void => {
    while (editor.commands.undo()) {
      editor.state.doc.check()
    }
  }
  const isNow = (...items: string[]): void =>
    expect(documentOf(editor)).toEqual(documentOf(open(text(list(...items)))))

  editor.chain().setTextSelection(4).splitListItem('listItem').insertContent('读者').run()
  isNow('甲', '读者', '乙')
  takeOver(editor, text(list('甲', '外部', '又一项', '读者', '乙')))
  takeOver(editor, text(list('甲', '外部', '又一项', '第三项', '读者', '乙')))
  undoAll()
  isNow('甲', '外部', '又一项', '第三项', '乙')
  while (editor.commands.redo()) {
    editor.state.doc.check()
  }
  isNow('甲', '外部', '又一项', '第三项', '读者', '乙')
  undoAll()
  isNow('甲', '外部', '又一项', '第三项', '乙')
})

it('puts it behind the words that a line was split from, or in front of them', () => {
  for (const [caret, saved, undone] of [
    [2, ['甲', '外部', '乙'], ['甲乙', '外部']],
    [1, ['外部', '甲乙'], ['外部', '甲乙']]
  ] as const) {
    const editor = open(text('甲乙'))
    editor.chain().setTextSelection(caret).splitBlock().run()
    replaceChangedBlocks(editor, encoded(text(...saved)))
    editor.commands.undo()
    expect(editor.getText({ blockSeparator: '|' }).replace(/\|$/, '')).toBe(undone.join('|'))
  }
})

it.each([
  [
    'below a page',
    text('甲乙', ONE, '丙丁'),
    text('新段', '甲', ONE, NEW, '丙丁'),
    text('新段', '甲', ONE, NEW, '丙字丁')
  ],
  ['in a list', list('丙丁', '戊'), list('丙丁', '戊改'), list('丙字丁', '戊改')],
  [
    'in a quote in a callout',
    text(callout(quote('甲', '丙丁'), '戊')),
    text(callout(quote('甲改', '丙丁', '新句'), '戊')),
    text(callout(quote('甲改', '丙字丁', '新句'), '戊'))
  ]
])('leaves the cursor in the words it was in, and what was typed there: %s', (_, ...sources) => {
  const [before, after, typed] = sources
  const editor = open(before)
  let place = 0
  editor.state.doc.descendants((node, pos) => {
    place = node.text === '丙丁' ? pos + 1 : place
  })
  editor.commands.setTextSelection(place)
  editor.commands.insertContent('字')
  takeOver(editor, typed)
  const { $from } = editor.state.selection
  expect([$from.parent.textContent, $from.parentOffset]).toEqual(['丙字丁', 2])
  editor.commands.undo()
  expect(documentOf(editor)).toEqual(documentOf(open(after)))
})

it.each<[string, (fail: () => void) => Plugin]>([
  ['before', (fail) => new Plugin({ filterTransaction: () => (fail(), true) })],
  ['after', (fail) => new Plugin({ view: () => ({ update: fail }) })]
])('never stops halfway, not even when something throws %s a change is made', (_, plugin) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const editor = open(text('甲', ONE, '乙', TWO, '丙'))
  let left = 2
  const fail = (): void => {
    if ((left -= 1) === 0) {
      throw new Error('on purpose')
    }
  }
  editor.registerPlugin(plugin(fail))
  left = 2
  takeOver(editor, text('甲改', ONE, '乙改', TWO, '丙改'))
  expect(log).toHaveBeenCalledOnce()
  log.mockRestore()
})

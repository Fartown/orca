// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { createRichMarkdownEditorCodec } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '@/components/editor/rich-markdown/raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '@/components/editor/rich-markdown/schema/rich-markdown-extensions'

const RED = '<span style="color: red">'
const BLUE = '<span style="color: blue">'

/** Opens `source` and selects from before the first `|` in the text to after the second one. */
function open(source: string): Editor {
  const codec = createRichMarkdownEditorCodec()
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createRichMarkdownExtensions({ codec }),
    content: encodeRawMarkdownHtmlForRichEditor(source, codec),
    contentType: 'markdown'
  })
  const places: number[] = []
  editor.state.doc.descendants((node, pos) => {
    for (const { index } of (node.text ?? '').matchAll(/\|/g)) {
      places.push(pos + index - places.length)
    }
  })
  const { tr } = editor.state
  places.forEach((place) => tr.delete(place, place + 1))
  const [from, to = from] = places
  editor.view.dispatch(
    tr.setSelection(TextSelection.create(tr.doc, from, to)).setMeta('addToHistory', false)
  )
  return editor
}

const edited = (source: string, edit: (editor: Editor) => void): string => {
  const editor = open(source)
  edit(editor)
  editor.state.doc.check()
  const written = editor.getMarkdown().trimEnd()
  editor.destroy()
  return written
}

const enter = (editor: Editor): void => void editor.commands.keyboardShortcut('Enter')
const remove = (editor: Editor): void => void editor.commands.deleteSelection()
const type = (editor: Editor): void => editor.view.dispatch(editor.state.tr.insertText('字'))

describe('tags that give text its look', () => {
  it.each([
    ['一对标签', '<u>一|二</u>', '<u>一</u>\n\n<u>二</u>'],
    [
      '套着的两对',
      `甲${RED}<u>一|二</u>三</span>乙`,
      `甲${RED}<u>一</u></span>\n\n${RED}<u>二</u>三</span>乙`
    ],
    ['列表项', '- 甲<u>一|二</u>', '- 甲<u>一</u>\n- <u>二</u>'],
    ['最后一个字后面', '<u>一二|</u>', '<u>一二</u>'],
    ['第一个字前面', '甲<u>|一二</u>', '甲\n\n<u>一二</u>']
  ])('keeps the look of both halves of a split: %s', (_, source, result) => {
    expect(edited(source, enter)).toBe(result)
  })

  it.each([
    ['删到结束标签外面', '<u>一|二</u>三|四', '<u>一</u>四'],
    ['从开始标签外面删起', '甲|乙<u>一|二</u>', '甲<u>二</u>'],
    ['跨两段', '<u>一|二</u>\n\n甲|乙', '<u>一</u>乙'],
    ['带样式的字全删掉', '甲|<u>一二</u>|乙', '甲乙'],
    ['里外两对都删空', `甲${RED}<u>|一二|</u></span>乙`, '甲乙']
  ])('keeps the look of what a deletion leaves: %s', (_, source, result) => {
    expect(edited(source, remove)).toBe(result)
  })

  it.each([
    ['两种颜色', `${RED}一|二</span>${BLUE}三|四</span>`, `${RED}一字</span>${BLUE}四</span>`],
    [
      '里外两对和另一对',
      `${RED}<u>一|二</u></span>${BLUE}<u>三|四</u>五</span>`,
      `${RED}<u>一字</u></span>${BLUE}<u>四</u>五</span>`
    ],
    [
      '从外面一对到里面一对',
      `${RED}一|二${BLUE}三|四</span>五</span>`,
      `${RED}一字${BLUE}四</span>五</span>`
    ],
    [
      '从里面一对到外面一对',
      `${RED}一${BLUE}二|三</span>四|五</span>`,
      `${RED}一${BLUE}二字</span>五</span>`
    ],
    [
      '隔着没有样式的字',
      `${RED}一|二</span>甲${BLUE}三|四</span>`,
      `${RED}一字</span>${BLUE}四</span>`
    ],
    ['同一种颜色', `${RED}一|二</span>甲${RED}三|四</span>`, `${RED}一字四</span>`],
    ['只有后一半有样式', `一|二${BLUE}三|四</span>`, `一字${BLUE}四</span>`]
  ])('keeps the look of what is beside a replacement: %s', (_, source, result) => {
    expect(edited(source, type)).toBe(result)
  })

  it.each([
    ['拆成两段', enter],
    ['换掉中间的字', type]
  ])('writes the source again after an edit is undone: %s', (_, edit) => {
    const source = `甲${RED}<u>一|二</u></span>${BLUE}三|四</span>乙`
    const undone = edited(source, (editor) => {
      edit(editor)
      editor.commands.undo()
    })
    expect(undone).toBe(source.replaceAll('|', ''))
  })

  it('leaves tags that have no other half as they are', () => {
    const typed = edited(
      '甲|乙 <u>没有结束 </ins>',
      (editor) => void editor.commands.insertContent('字')
    )
    expect(typed).toBe('甲字乙 <u>没有结束 </ins>')
  })
})

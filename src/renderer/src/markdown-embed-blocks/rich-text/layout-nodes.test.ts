// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { getMarkdownRichModeUnsupportedReason } from '@/components/editor/markdown/render-mode/markdown-rich-mode'
import { commitRichMarkdownSerialization } from '@/components/editor/rich-markdown/document/rich-markdown-serialization-commit'
import { createRichMarkdownEditorCodec } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '@/components/editor/rich-markdown/raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '@/components/editor/rich-markdown/schema/rich-markdown-extensions'

const CALLOUT =
  '<callout background-color="rgb(254,241,241)" border-color="rgb(249,142,139)" emoji="💡">'

const CODE = '```html-box\n|甲 <input>\n```'

const callout = (text: string): string => `${CALLOUT}\n\n${text}\n\n</callout>`

const grid = (...columns: [share: string, text: string][]): string =>
  `<grid>\n${columns
    .map(([share, text]) => `<column width-ratio="${share}">\n\n${text}\n\n</column>`)
    .join('\n')}\n</grid>`

function read(source: string): Editor {
  const codec = createRichMarkdownEditorCodec()
  return new Editor({
    element: document.createElement('div'),
    extensions: createRichMarkdownExtensions({ codec }),
    content: encodeRawMarkdownHtmlForRichEditor(source, codec),
    contentType: 'markdown'
  })
}

/** Opens `source` and selects from before the first `|` in the text to after the second one. */
function open(source: string): Editor {
  const editor = read(source)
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

/** What the file of `source` holds after an edit. */
function saved(source: string, edit: (editor: Editor) => void): string {
  const editor = open(source)
  const written = source.replaceAll('|', '')
  const refs = {
    originalSourceRef: { current: written },
    baseCanonicalRef: { current: editor.getMarkdown() },
    lastCommittedMarkdownRef: { current: written }
  }
  edit(editor)
  editor.state.doc.check()
  const { markdown } = commitRichMarkdownSerialization(editor, refs, (merged) => {
    const again = read(merged)
    const canonical = again.getMarkdown()
    again.destroy()
    return canonical
  })
  editor.destroy()
  return markdown.trimEnd()
}

const type = ({ view }: Editor): void => view.dispatch(view.state.tr.insertText('字'))
const backspace = ({ view }: Editor): void => {
  const event = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true })
  view.someProp('handleKeyDown', (handle) => handle(view, event))
}

describe('callouts and columns', () => {
  it('writes no other line of a list item when a line in it is split', () => {
    const source = `1. 甲\n   ${CALLOUT}\n   一|二\n   </callout>\n2. 乙`
    expect(saved(source, ({ commands }) => commands.splitBlock()).replace(/ +$/gm, '')).toBe(
      source.replace('|', '\n\n   ')
    )
  })

  it.each([
    ['高亮块', `前\n\n${callout('一|\n\n* 二\n* 三')}\n\n后`],
    ['分栏', grid(['0.300000', '左|'], ['0.700000', '# 右\n\n第二段'])],
    ['空栏', grid(['0.500000', '左|'], ['0.500000', ''])],
    ['一栏', grid(['1.000000', '只有一栏|'])],
    ['栏里的高亮块', grid(['0.500000', callout('一|')], ['0.500000', '右'])],
    ['引用里', `> ${CALLOUT}\n>\n> 一|\n>\n> </callout>`],
    ['列表项里', `- 甲\n\n  ${CALLOUT}\n\n  一|\n\n  </callout>\n\n- 乙`],
    ['编号列表项里', `1. 甲\n   ${CALLOUT}\n   一|\n   </callout>\n2. 乙`],
    ['编号列表项里写在一行', `1. 甲\n   ${CALLOUT}一|</callout>\n2. 乙`],
    ['编号列表项里的编号列表', `1. 甲\n   ${CALLOUT}\n   1. 一|\n   </callout>\n2. 乙`],
    ['不空行', `前\n${CALLOUT}\n一|\n</callout>\n后`],
    ['挨着编号列表', `1. 甲\n2. 乙\n${CALLOUT}\n一|\n</callout>\n后`],
    ['写在一行', `${CALLOUT}一|</callout>`],
    ['代码里的标签', callout('一|\n\n```\n</callout>\n```')]
  ])('saves the tags, and what is around typed text, as they were written: %s', (_, source) => {
    const typed = saved(source, (editor) => {
      expect(editor.state.doc.toString()).toMatch(/calloutBlock|columnsBlock/)
      type(editor)
    })
    expect(typed).toBe(source.replace('|', '字'))
    const above = source.replace('|', '')
    expect(saved(`${above}\n\n末|尾`, type)).toBe(`${above}\n\n末字尾`)
    expect(getMarkdownRichModeUnsupportedReason(above)).toBeNull()
  })

  it.each([
    ['从前面选到块里', `甲|乙\n\n${callout('一|二\n\n三')}`, `甲二\n\n${callout('三')}`],
    ['从块里选到后面', `${callout('零\n\n一|二')}\n\n甲|乙`, callout('零\n\n一乙')],
    ['块里的字全选上', `${callout('|一|')}\n\n后`, `${callout('')}\n\n后`],
    ['从一栏选到另一栏', grid(['0.300000', '一|二'], ['0.700000', '三|四\n\n五']), '一四\n\n五'],
    [
      '一栏的开头',
      grid(['0.300000', '一'], ['0.700000', '|二\n\n三']),
      grid(['0.300000', '一二'], ['0.700000', '三'])
    ],
    [
      '空的一栏',
      grid(['0.200000', '一'], ['0.300000', '二'], ['0.500000', '|']),
      grid(['0.500000', '一'], ['0.500000', '二'])
    ],
    ['两栏里空的一栏', grid(['0.300000', '一'], ['0.700000', '|']), '一'],
    [
      '有一栏没写宽度',
      grid(['0.200000', '一'], ['0.300000', '二'], ['0.500000', '|']).replace(
        ' width-ratio="0.300000"',
        ''
      ),
      grid(['0.500000', '一'], ['0.500000', '二'])
    ],
    [
      '两种写法的宽度',
      grid(['0.200000', '一'], ['0.300000', '二'], ['0.500000', '|']).replace(
        'width-ratio="0.200000"',
        'width="20"'
      ),
      grid(['0.500000', '一'], ['0.500000', '二'])
    ],
    [
      '分栏后面的代码开头',
      `${grid(['1.000000', '一'])}\n\n${CODE}`,
      `${grid(['1.000000', '一'])}\n\n${CODE.replace('|', '')}`
    ],
    [
      '一栏开头的代码',
      grid(['0.500000', '一'], ['0.500000', CODE]),
      grid(['0.500000', '一'], ['0.500000', CODE.replace('|', '')])
    ]
  ])('Backspace leaves whole tags and all other text, and is undone: %s', (_, source, left) => {
    expect(saved(source, backspace)).toBe(left)
    const undone = saved(source, (editor) => {
      backspace(editor)
      editor.commands.undo()
    })
    expect(undone).toBe(source.replaceAll('|', ''))
  })

  it('selects a callout before Backspace deletes it', () => {
    const source = `${callout('|一\n\n二')}\n\n后`
    const untouched = saved(source, (editor) => {
      backspace(editor)
      expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    })
    expect(untouched).toBe(source.replace('|', ''))
    const deleted = saved(source, (editor) => {
      backspace(editor)
      backspace(editor)
    })
    expect(deleted).toBe('后')
  })
})

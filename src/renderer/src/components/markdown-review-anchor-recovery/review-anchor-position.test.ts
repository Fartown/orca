// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { createRichMarkdownExtensions } from '../editor/rich-markdown/schema/rich-markdown-extensions'
import { createRichMarkdownEditorCodec } from '../editor/rich-markdown/document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '../editor/rich-markdown/raw-source/raw-markdown-html'
import { getRichMarkdownCommentBlocks } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { measureRichMarkdownReviewNotePositions } from '../editor/rich-markdown/review/rich-markdown-review-note-positioning'
import { captureMarkdownPosition } from './markdown-position'
import { buildMarkdownAnchorDocumentIndex } from './markdown-review-anchor-document'
import {
  captureRichMarkdownPosition,
  captureRichMarkdownPositionInput
} from './rich-markdown-anchor-document'
import { richMarkdownAnnotationHighlightPluginKey } from '../editor/rich-markdown/review/rich-markdown-annotation-highlight'
import {
  resolveMarkdownReviewAnchorPosition,
  resolveMarkdownReviewHighlightRanges,
  resolveMarkdownReviewScrollTarget
} from './review-anchor-position'

const editors: Editor[] = []
const codec = createRichMarkdownEditorCodec()

function fixture(source = '# Heading\n\nFirst paragraph\n\nLast paragraph') {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = new Editor({
    element,
    extensions: createRichMarkdownExtensions({ codec }),
    content: source,
    contentType: 'markdown'
  })
  editors.push(editor)
  editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false))
  const coordinates = vi.spyOn(editor.view, 'coordsAtPos').mockImplementation((pos) => ({
    top: pos,
    bottom: pos + 20,
    left: 0,
    right: 10
  }))
  const comment: DiffComment = {
    id: 'original-note',
    worktreeId: 'owner-workspace',
    filePath: 'notes.md',
    source: 'markdown',
    lineNumber: 2,
    selectedText: 'Last paragraph',
    body: 'Keep this note',
    createdAt: 1,
    side: 'modified'
  }
  const resolve = (note: DiffComment, markdownSourceLineOffset = 0) =>
    resolveMarkdownReviewAnchorPosition({
      editor,
      comment: note,
      blocks: getRichMarkdownCommentBlocks(editor),
      containerRect: new DOMRect(0, 10, 600, 400),
      scrollTop: 30,
      markdownSourceLineOffset
    })
  return { editor, comment, coordinates, resolve }
}

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.destroy()
  }
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('saved Markdown review anchors', () => {
  it.each([2, 999])('recovers moved text when saved line %s has no block', (lineNumber) => {
    const { editor, comment, coordinates, resolve } = fixture()
    const block = getRichMarkdownCommentBlocks(editor).find((entry) => entry.startLine === 5)!
    const note = { ...comment, lineNumber }
    const result = resolve(note)
    expect(result).toEqual({ comment: note, top: block.from + 20 })
    expect(result.comment).toBe(note)
    expect(coordinates).toHaveBeenCalledWith(block.from)
  })

  it('does not use a stale line for changed quotes or unresolved line-only notes', () => {
    const { comment, resolve } = fixture()
    expect(resolve({ ...comment, selectedText: 'Removed text', lineNumber: 3 })).toMatchObject({
      top: 0,
      anchorState: 'missing'
    })
    expect(resolve({ ...comment, lineNumber: 999, selectedText: undefined })).toMatchObject({
      top: 0,
      anchorState: 'missing'
    })
  })

  it('does not treat a valid old line as proof of identity for a note without text', () => {
    const { comment, resolve } = fixture()
    const note = { ...comment, lineNumber: 103, selectedText: undefined }
    expect(resolve(note, 100)).toMatchObject({ anchorState: 'missing', top: 0 })
    expect(resolve({ ...comment, lineNumber: 102 }, 100).anchorUnresolved).toBeUndefined()
  })

  it('keeps a note visible while source geometry cannot be measured', () => {
    const { comment, coordinates, resolve } = fixture()
    coordinates.mockImplementation(() => {
      throw new Error('Source geometry unavailable')
    })
    expect(resolve(comment)).toEqual({
      comment,
      top: 0,
      anchorUnresolved: true,
      anchorState: 'hidden'
    })
  })

  it('aligns highlight ranges, scroll targets, and Unicode whitespace matching with card positions', () => {
    const { editor, comment, resolve } = fixture(
      '# Title\n\nFirst token here\n\nSecond token here\n\n10 AM timestamp'
    )
    const blocks = getRichMarkdownCommentBlocks(editor)
    const movedRepeated = { ...comment, lineNumber: 6, selectedText: 'token' }
    const position = resolve(movedRepeated)
    const highlights = resolveMarkdownReviewHighlightRanges({
      editor,
      comment: movedRepeated,
      blocks,
      markdownSourceLineOffset: 0
    })
    const scrollTarget = resolveMarkdownReviewScrollTarget({
      editor,
      comment: movedRepeated,
      blocks,
      markdownSourceLineOffset: 0
    })
    expect(position.anchorState).toBe('ambiguous')
    expect(highlights).toEqual([])
    expect(scrollTarget).toBeNull()

    // Narrow no-break space (U+202F) matches normalized ASCII space without false unresolved state.
    const unicodeSpace = { ...comment, lineNumber: 7, selectedText: '10 AM timestamp' }
    expect(resolve(unicodeSpace).anchorUnresolved).toBeUndefined()

    const deleted = { ...comment, lineNumber: 5, selectedText: 'Deleted phrase' }
    expect(
      resolveMarkdownReviewScrollTarget({
        editor,
        comment: deleted,
        blocks,
        markdownSourceLineOffset: 0
      })
    ).toBeNull()
  })

  it('finds what the preview shows as a drawing, a picture, a table or colored words', () => {
    const drawing = '<whiteboard type="svg" path="@./a.svg"></whiteboard>'
    const { editor, comment } = fixture(
      encodeRawMarkdownHtmlForRichEditor(
        [
          '开头',
          drawing,
          '![照片](b.png)',
          `<table><tbody><tr><td>左${drawing.replace('a.svg', 'c.svg')}</td><td>右</td></tr></tbody></table>`,
          '前<span style="color:rgb(216,57,49)">红字</span>后',
          '结尾'
        ].join('\n\n'),
        codec
      )
    )
    const preview = buildMarkdownAnchorDocumentIndex(
      ['开头', '', '', '左 右', '前红字后', '结尾'].map((text, at) => ({
        startLine: at * 2 + 1,
        endLine: at * 2 + 1,
        text
      }))
    )
    const placeOf = (selectedText: string): string | undefined => {
      const at = preview.fullText.indexOf(selectedText)
      const target = resolveMarkdownReviewScrollTarget({
        editor,
        comment: {
          ...comment,
          selectedText,
          ...(at !== -1 && {
            markdownAnchor: captureMarkdownPosition(preview, at, at + selectedText.length)
          })
        },
        blocks: getRichMarkdownCommentBlocks(editor),
        markdownSourceLineOffset: 0
      })
      const node = target && editor.state.doc.resolve(target.from).nodeAfter
      return node ? (node.text ?? node.attrs.alt ?? node.attrs.value) : undefined
    }
    expect(placeOf('./a.svg')).toBe(drawing)
    expect(placeOf('照片')).toBe('照片')
    expect(placeOf('./c.svg')).toMatch(/^<table>/)
    expect(placeOf('左 右')).toMatch(/^<table>/)
    expect(placeOf('红字')).toBe('红字')
    expect(placeOf('./d.svg')).toBeUndefined()
  })

  it('saves and finds a paragraph of a list, a quote or a column the way the preview does', () => {
    const { editor, comment } = fixture(
      encodeRawMarkdownHtmlForRichEditor(
        [
          '# 标题',
          '- 第一项\n  - 里层项\n- 第二项\n\n  第二项的另一段',
          '> 引用一\n>\n> 引用二',
          '<callout emoji="💡">\n\n高亮一\n\n## 高亮块里的标题\n\n高亮二\n\n</callout>',
          '<grid>\n<column>\n\n左栏\n\n</column>\n<column>\n\n右栏\n\n</column>\n</grid>',
          '| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |',
          '结尾'
        ].join('\n\n'),
        codec
      )
    )
    const indexOf = (blocks: string[]) =>
      buildMarkdownAnchorDocumentIndex(
        blocks.map((text, at) => ({
          startLine: at + 1,
          endLine: at + 1,
          text,
          headingText: text.endsWith('标题') ? text : undefined
        }))
      )
    const words = [
      ['标题'],
      ['第一项', '里层项', '第二项', '第二项的另一段'],
      ['引用一', '引用二'],
      ['高亮一', '高亮块里的标题', '高亮二'],
      ['左栏', '右栏'],
      ['甲 乙 丙 丁'],
      ['结尾']
    ]
    const preview = indexOf(words.flat())
    const inWholeBlocks = indexOf(words.map((block) => block.join(' ')))
    const { doc } = editor.state
    for (const span of preview.spans) {
      const selectedText = preview.fullText.slice(span.from, span.to)
      const saved = captureMarkdownPosition(preview, span.from, span.to)
      for (const markdownAnchor of [
        saved,
        captureMarkdownPosition(inWholeBlocks, span.from, span.to)
      ]) {
        const ranges = resolveMarkdownReviewHighlightRanges({
          editor,
          comment: { ...comment, selectedText, markdownAnchor },
          blocks: getRichMarkdownCommentBlocks(editor),
          markdownSourceLineOffset: 0
        })
        const found = ranges.map(({ from, to }) => doc.textBetween(from, to))
        expect(found.join(' ')).toBe(selectedText)
        const target = { from: ranges[0]!.from, to: ranges.at(-1)!.to, selectedText }
        expect(captureRichMarkdownPosition(editor, target)).toEqual(saved)
      }
    }
  })

  it('saves a note where its text is by then when the document changed while it was written', () => {
    const { editor, resolve, comment } = fixture('甲\n\n同一句\n\n乙\n\n同一句\n\n丙')
    const secondPlace = (): number => {
      let place = -1
      editor.state.doc.descendants(({ text }, pos) => {
        place = text === '同一句' ? pos : place
      })
      return place
    }
    const from = secondPlace()
    const target = { from, to: from + 3, selectedText: '同一句', lineNumber: 7 }
    const activeRange = { from: target.from, to: target.to }
    editor.view.dispatch(
      editor.state.tr.setMeta(richMarkdownAnnotationHighlightPluginKey, { activeRange })
    )
    const { schema, tr } = editor.state
    const added = ['新一', '新二'].map((text) => schema.node('paragraph', null, schema.text(text)))
    editor.view.dispatch(tr.insert(0, added))
    const saved = captureRichMarkdownPositionInput(editor, target, 100)
    expect(saved).toMatchObject({ lineNumber: 111, startLine: undefined, selectedText: '同一句' })
    expect(secondPlace()).toBeGreaterThan(from)
    expect(resolve({ ...comment, ...saved }).top).toBe(secondPlace() + 20)
  })

  it('preserves every note and stacks unresolved cards in an emptied document', () => {
    const { editor, comment } = fixture('')
    const notes = [comment, { ...comment, id: 'other-note', lineNumber: 999, body: 'Other body' }]
    const originalNotes = structuredClone(notes)
    const container = document.createElement('div')
    const positions = measureRichMarkdownReviewNotePositions({
      editor,
      container,
      markdownComments: notes,
      markdownSourceLineOffset: 0
    })
    expect(positions.map((position) => position.comment)).toEqual(notes)
    expect(positions.every((position) => position.anchorUnresolved)).toBe(true)
    expect(positions[1]!.top).toBeGreaterThan(positions[0]!.top)
    expect(notes).toEqual(originalNotes)
  })
})

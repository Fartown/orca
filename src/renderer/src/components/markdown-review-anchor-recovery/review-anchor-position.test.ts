// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { createRichMarkdownExtensions } from '../editor/rich-markdown/schema/rich-markdown-extensions'
import { createRichMarkdownEditorCodec } from '../editor/rich-markdown/document/rich-markdown-source-transport'
import { getRichMarkdownCommentBlocks } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { measureRichMarkdownReviewNotePositions } from '../editor/rich-markdown/review/rich-markdown-review-note-positioning'
import {
  resolveMarkdownReviewAnchorPosition,
  resolveMarkdownReviewHighlightRanges,
  resolveMarkdownReviewScrollTarget
} from './review-anchor-position'

const editors: Editor[] = []

function fixture(source = '# Heading\n\nFirst paragraph\n\nLast paragraph') {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = new Editor({
    element,
    extensions: createRichMarkdownExtensions({ codec: createRichMarkdownEditorCodec() }),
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

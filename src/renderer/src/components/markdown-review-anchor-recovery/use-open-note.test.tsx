// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { useLayoutEffect, useRef } from 'react'
import { afterEach, expect, it } from 'vitest'
import { useNoteFollowsContent, useOpenNote } from './use-open-note'
import { useWrittenNote, type WrittenNote } from './use-written-note'

afterEach(cleanup)

function Input({ written }: { written: WrittenNote }) {
  const { body, textareaRef, onWrite } = useWrittenNote(written)
  return (
    <textarea ref={textareaRef} value={body} onChange={(event) => onWrite(event.currentTarget)} />
  )
}

function Preview({ content, on }: { content: string; on: string }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const { openNote, keepOpenNoteOn, setActiveAnnotationBlockKey } = useOpenNote(rootRef, content)
  useNoteFollowsContent(content, openNote, keepOpenNoteOn)
  useLayoutEffect(() => setActiveAnnotationBlockKey(on), [on, setActiveAnnotationBlockKey])
  return (
    <div ref={rootRef}>
      {content.split('\n').map((text, index) => {
        const key = `p:${index + 1}-${index + 1}`
        return (
          <div
            key={index}
            title={text}
            data-annotation-block-key={key}
            data-source-line={index + 1}
            data-source-end-line={index + 1}
          >
            {openNote?.blockKey === key ? <Input written={openNote.written} /> : null}
          </div>
        )
      })}
    </div>
  )
}

it('keeps what is written for a block, on that block, while the document changes', () => {
  const { container, rerender } = render(<Preview content={'甲\n乙\n丙'} on="p:2-2" />)
  const input = () => container.querySelector('textarea')
  const isOn = () => input()?.closest('div')?.title
  expect(document.activeElement).toBe(input())
  fireEvent.change(input()!, { target: { value: '写到一半' } })
  input()!.setSelectionRange(2, 2)

  rerender(<Preview content={'新一\n新二\n甲\n乙\n丙'} on="p:2-2" />)
  expect([isOn(), input()?.value, input()?.selectionStart]).toEqual(['乙', '写到一半', 2])
  expect(document.activeElement).toBe(input())

  rerender(<Preview content={'新一\n新二\n甲\n乙，改过\n丙'} on="p:2-2" />)
  expect([isOn(), input()?.value]).toEqual(['乙，改过', '写到一半'])

  rerender(<Preview content={'新一\n新二\n甲\n丙'} on="p:2-2" />)
  expect([isOn(), input()?.value]).toEqual(['丙', '写到一半'])

  input()!.blur()
  rerender(<Preview content={'新一\n新二\n甲\n丙'} on="p:1-1" />)
  expect([isOn(), input()?.value, input()?.selectionStart]).toEqual(['新一', '写到一半', 4])
  expect(document.activeElement).toBe(input())
})

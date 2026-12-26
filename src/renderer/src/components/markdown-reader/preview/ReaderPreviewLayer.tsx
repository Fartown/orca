import { ChangeMarks } from '../changes/ChangeMarks'
import { HeadingLink } from '../contents/HeadingLink'
import { NoteBubbles } from '../notes/NoteBubbles'

/** The button that every block with room for notes has; a reader shows one for the block that is pointed at. */
export function openNoteOn(block: Element | null | undefined): void {
  block
    ?.querySelector<HTMLButtonElement>(
      ':scope > .markdown-annotation-controls > .markdown-annotation-add'
    )
    ?.click()
}

/** What a reader draws on both sides of the text of a preview. */
export function ReaderPreviewLayer(): React.JSX.Element {
  return (
    <>
      <NoteBubbles onAdd={openNoteOn} />
      <HeadingLink />
      <ChangeMarks />
    </>
  )
}

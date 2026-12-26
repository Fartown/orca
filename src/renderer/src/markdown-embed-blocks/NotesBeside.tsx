import { useIsInReader } from '@/components/markdown-reader/reader-session'
import type React from 'react'
import { createContext, useCallback, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { putNotesBeside } from './notes-beside'

/** There is something beside the blocks in here: their notes go on the right of all of it. */
const HasBlocksBesideContext = createContext(false)

/** Around the cells of a table or the columns of a document. */
export function BlocksBeside({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <HasBlocksBesideContext value={true}>{children}</HasBlocksBesideContext>
}

function PutBeside({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [placed, setPlaced] = useState<{ host: HTMLElement; block: HTMLElement } | null>(null)
  const place = useCallback((marker: HTMLElement | null) => {
    const block = marker?.closest<HTMLElement>('[data-annotation-block-key]')
    if (!block) {
      return undefined
    }
    const host = document.createElement('div')
    const remove = putNotesBeside(host, block)
    // Only then are the notes put in it: the one that is written takes the focus where it is.
    setPlaced({ host, block })
    return remove
  }, [])
  // Notes can be some way from what they are on: that is marked while one is pointed at.
  const mark = (isPointed: boolean): void => {
    placed?.block.toggleAttribute('data-note-pointed', isPointed)
  }
  return (
    <>
      <span ref={place} hidden />
      {placed &&
        createPortal(
          <div onPointerEnter={() => mark(true)} onPointerLeave={() => mark(false)}>
            {children}
          </div>,
          placed.host
        )}
    </>
  )
}

/** The button that adds a note to a block, the note that is being written, and the notes there are. */
export function BlockNotes({
  hasNotes,
  children: [button, draft, notes]
}: {
  hasNotes: boolean
  children: [button: React.ReactNode, draft: React.ReactNode, notes: React.ReactNode]
}): React.JSX.Element {
  // A reader has its notes in a list of its own.
  const isInReader = useIsInReader()
  const hasBlocksBeside = useContext(HasBlocksBesideContext) && !isInReader
  const written = (
    <>
      {draft}
      {notes}
    </>
  )
  return (
    <div className="markdown-annotation-controls" data-orca-export-hide="true">
      {button}
      {hasBlocksBeside && (hasNotes || draft) ? <PutBeside>{written}</PutBeside> : written}
    </div>
  )
}

/** A `div` of the document; one with columns has a place on its right for the notes on them. */
export function LayoutDiv({
  hasNotes,
  ...props
}: React.ComponentProps<'div'> & { hasNotes: boolean }): React.JSX.Element {
  return hasNotes && props.className?.split(' ').includes('orca-grid') ? (
    <div className="markdown-annotation-block" data-notes-beside="columns">
      <BlocksBeside>
        <div {...props} />
      </BlocksBeside>
      <div className="markdown-annotation-controls" data-orca-export-hide="true" />
    </div>
  ) : (
    <div {...props} />
  )
}

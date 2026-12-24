import { useLayoutEffect, useSyncExternalStore } from 'react'
import type { Node } from '@tiptap/pm/model'
import {
  HTML_BOX_LANGUAGE,
  markdownEmbedLanguage
} from '../../../../shared/markdown-embed-blocks/embed-language'
import { readRichEmbedTag } from './RichEmbedTag'

/** The code blocks that show the source of their page beside it. */
const opened = new WeakSet<Node>()
const listeners = new Set<() => void>()
let version = 0

function changeOpened(change: () => void): void {
  change()
  version += 1
  listeners.forEach((listener) => listener())
}

/** Says that the source of the page `node` is written as can be read in the editor, while it can. */
export function useOpenedEmbedSource(node: Node, isOpen: boolean): void {
  useLayoutEffect(() => {
    if (!isOpen) {
      return
    }
    changeOpened(() => opened.add(node))
    return () => changeOpened(() => opened.delete(node))
  }, [isOpen, node])
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Another number whenever `isHiddenEmbedSource` may answer otherwise, for as long as it is asked. */
export const useOpenedEmbedSources = (asking: boolean): number =>
  useSyncExternalStore(subscribe, () => (asking ? version : 0))

/** Whether the text at `position` is the source of a block that the editor shows instead of it. */
export function isHiddenEmbedSource(document: Node, position: number): boolean {
  const { parent, nodeAfter } = document.resolve(position)
  return (
    (markdownEmbedLanguage(parent.attrs.language) === HTML_BOX_LANGUAGE && !opened.has(parent)) ||
    (nodeAfter !== null && readRichEmbedTag(nodeAfter) !== null)
  )
}

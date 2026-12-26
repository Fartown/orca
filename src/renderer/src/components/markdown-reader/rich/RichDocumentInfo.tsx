import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { DocumentInfo } from '../document-info/DocumentInfo'

const infoPlace = new PluginKey<DecorationSet>('markdownReaderInfo')

function placed(doc: ProseMirrorNode, host: HTMLElement): DecorationSet {
  const first = doc.firstChild
  const isTitle = first?.type.name === 'heading' && first.attrs.level === 1
  return DecorationSet.create(doc, [
    Decoration.widget(isTitle ? first.nodeSize : 0, host, {
      key: 'markdown-reader-info',
      side: -1,
      ignoreSelection: true,
      stopEvent: () => true
    })
  ])
}

/** The line below the title, between the blocks of the editor but no part of the document. */
export function RichDocumentInfo({ editor }: { editor: Editor }): React.ReactPortal {
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.contentEditable = 'false'
    return element
  })
  useEffect(() => {
    if (editor.isDestroyed) {
      return
    }
    editor.registerPlugin(
      new Plugin<DecorationSet>({
        key: infoPlace,
        state: {
          init: (_config, state) => placed(state.doc, host),
          apply: (transaction, current) =>
            transaction.docChanged ? placed(transaction.doc, host) : current
        },
        props: { decorations: (state) => infoPlace.getState(state) }
      })
    )
    return () => {
      if (!editor.isDestroyed) {
        editor.unregisterPlugin(infoPlace)
      }
    }
  }, [editor, host])
  return createPortal(<DocumentInfo />, host)
}

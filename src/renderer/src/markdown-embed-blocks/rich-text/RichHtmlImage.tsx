import type React from 'react'
import { useSyncExternalStore } from 'react'
import { NodeViewWrapper, type Editor, type NodeViewProps } from '@tiptap/react'
import { useLocalImageSrc } from '@/components/editor/document-images/useLocalImageSrc'
import {
  getRichMarkdownImageResolverContextVersion,
  readRichMarkdownImageResolverContext,
  subscribeRichMarkdownImageResolverContext
} from '@/components/editor/rich-markdown/images/rich-markdown-image-context'
import { documentResourceAccess } from '@/lib/files/access/local-file-access'
import { recomputeOn } from '@/lib/recompute-on'

const IMAGE = /^\s*<img\b[^>]*>\s*$/i

/** Whether `node` is an image written as HTML, which is how one with a size is written. */
export const isRichHtmlImage = ({ attrs }: NodeViewProps['node']): boolean =>
  IMAGE.test(String(attrs.value))

/** An image of the document that `editor` has open, from beside that document. */
export function RichDocumentImage({
  editor,
  src,
  alt = '',
  ...image
}: React.ComponentPropsWithoutRef<'img'> & { editor: Editor }): React.JSX.Element {
  const version = useSyncExternalStore(
    (listener) => subscribeRichMarkdownImageResolverContext(editor, listener),
    () => getRichMarkdownImageResolverContextVersion(editor)
  )
  const { filePath, runtimeContext } = recomputeOn([version], () =>
    readRichMarkdownImageResolverContext(editor)
  )
  const shown = useLocalImageSrc(
    src,
    filePath,
    undefined,
    runtimeContext,
    documentResourceAccess(filePath)
  )
  return <img {...image} src={shown} alt={alt} draggable={false} />
}

export function RichHtmlImage({ node, editor, selected }: NodeViewProps): React.JSX.Element {
  const image = new DOMParser().parseFromString(String(node.attrs.value), 'text/html').images[0]
  const written = (name: string): string | undefined => image?.getAttribute(name) ?? undefined
  return (
    <NodeViewWrapper as={node.isInline ? 'span' : 'div'}>
      <RichDocumentImage
        editor={editor}
        src={written('src')}
        alt={written('alt')}
        width={written('width')}
        height={written('height')}
        className={selected ? 'outline-2 outline-offset-2 outline-ring/80' : undefined}
      />
    </NodeViewWrapper>
  )
}

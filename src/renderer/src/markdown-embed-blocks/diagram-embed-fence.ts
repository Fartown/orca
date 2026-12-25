import type { Element } from 'hast'
import { getMarkdownPreviewTreeText } from '@/components/editor/markdown-preview/render-tree/markdown-preview-tree-content'
import {
  markdownDiagramEmbedLanguageOfClass,
  type MarkdownDiagramEmbedLanguage
} from '../../../shared/markdown-embed-blocks/diagram-embed-language'

export type MarkdownDiagramEmbedFence = { language: MarkdownDiagramEmbedLanguage; source: string }

/**
 * The text of a fenced `code` element, read from the syntax tree: highlighting may already have
 * split it into spans, so the rendered children no longer carry it as one string.
 */
export function fenceText(code: Element): string {
  return getMarkdownPreviewTreeText(code, false).trimEnd()
}

/** Whether a `code` element is a fence drawn as a diagram instead of shown as code. */
export function isMarkdownDiagramEmbedCode(code: Element): boolean {
  return markdownDiagramEmbedLanguageOfClass(code.properties.className) !== null
}

/** The diagram a fenced `code` element holds. */
export function markdownDiagramEmbedCode(
  code: Element | undefined
): MarkdownDiagramEmbedFence | null {
  const language = code ? markdownDiagramEmbedLanguageOfClass(code.properties.className) : null
  return code && language ? { language, source: fenceText(code) } : null
}

/** The diagram a `pre` holds in its fenced code. */
export function markdownDiagramEmbedFence(
  pre: Element | undefined
): MarkdownDiagramEmbedFence | null {
  return markdownDiagramEmbedCode(
    pre?.children.find(
      (child): child is Element => child.type === 'element' && child.tagName === 'code'
    )
  )
}

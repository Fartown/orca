import { expect, it } from 'vitest'
import {
  getMarkdownDocumentIndex,
  getMarkdownDocLinkAnchor,
  parseMarkdownDocLink,
  resolveMarkdownDocLink
} from '../../editor/markdown/documents/markdown-doc-links'
import { sectionLink } from './section-link'

const document = {
  filePath: '/repo/docs/来信 预览/journal.md',
  relativePath: 'docs/来信 预览/journal.md',
  basename: 'journal.md',
  name: 'journal'
}

it.each([
  [{ id: '1-关键-文档', title: '1. 关键 文档' }, '[[docs/来信 预览/journal.md#1. 关键 文档]]'],
  [{ id: '结论-1', title: '结论' }, '[[docs/来信 预览/journal.md#结论-1]]'],
  [{ id: 'a--b', title: 'a | b' }, '[[docs/来信 预览/journal.md#a--b]]']
])('leads back to the section %o', (section, text) => {
  const link = sectionLink(document.relativePath, section)
  expect(link).toBe(text)
  const target = parseMarkdownDocLink(link.slice(2, -2))!.target
  const found = resolveMarkdownDocLink(target, getMarkdownDocumentIndex([document]))
  expect(found).toMatchObject({ status: 'resolved', document })
  expect(getMarkdownDocLinkAnchor(found.status === 'resolved' ? (found.heading ?? '') : '')).toBe(
    section.id
  )
})

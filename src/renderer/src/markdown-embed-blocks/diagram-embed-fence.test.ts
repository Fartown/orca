import type { Element } from 'hast'
import { expect, it } from 'vitest'
import { markdownDiagramEmbedFence } from './diagram-embed-fence'

function pre(className: string[], children: Element['children']): Element {
  return {
    type: 'element',
    tagName: 'pre',
    properties: {},
    children: [{ type: 'element', tagName: 'code', properties: { className }, children }]
  }
}

it('reads a drawn fence back from highlighted code as the text that was written', () => {
  const highlighted = pre(
    ['hljs', 'language-svg'],
    [
      {
        type: 'element',
        tagName: 'span',
        properties: {},
        children: [{ type: 'text', value: '<svg>' }]
      },
      { type: 'text', value: '\n  ' },
      {
        type: 'element',
        tagName: 'span',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'span',
            properties: {},
            children: [{ type: 'text', value: '<rect/></svg>' }]
          }
        ]
      },
      { type: 'text', value: '\n' }
    ]
  )
  expect(markdownDiagramEmbedFence(highlighted)).toEqual({
    language: 'svg',
    source: '<svg>\n  <rect/></svg>'
  })
})

it('leaves other fences, Mermaid included, to the code and Mermaid paths', () => {
  expect(
    markdownDiagramEmbedFence(pre(['language-mermaid'], [{ type: 'text', value: 'x' }]))
  ).toBeNull()
  expect(
    markdownDiagramEmbedFence(pre(['language-svgo'], [{ type: 'text', value: 'x' }]))
  ).toBeNull()
  expect(
    markdownDiagramEmbedFence(pre(['language-SVG'], [{ type: 'text', value: '<svg/>' }]))
  ).toEqual({ language: 'svg', source: '<svg/>' })
})

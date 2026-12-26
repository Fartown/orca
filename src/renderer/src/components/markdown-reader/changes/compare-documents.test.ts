import type { ElementContent, Root } from 'hast'
import { expect, it } from 'vitest'
import { compareMarkdown } from './compare-markdown'

/** `{+new+}`, `[-old-]`, and `|` before each block with a change. */
function shown(nodes: Root['children'] | ElementContent[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        return node.value
      }
      if (node.type !== 'element') {
        return ''
      }
      const inside = shown(node.children)
      const classes = Array.isArray(node.properties.className) ? node.properties.className : []
      const text = classes.includes('orca-added')
        ? `{+${inside}+}`
        : classes.includes('orca-removed')
          ? `[-${inside}-]`
          : inside
      return node.properties.dataOrcaChange === undefined ? text : `|${text}`
    })
    .join('')
}

const compare = (before: string, after: string) => {
  const {
    tree,
    marked: _marked,
    ...counts
  } = compareMarkdown(before, after, {
    titleLine: 1,
    removedProperties: {}
  })
  return { text: shown(tree.children), ...counts }
}

it('crosses out what went and marks what came, word by word', () => {
  expect(
    compare('# 标题\n\n本机收到新信时先显示正文。', '# 标题\n\n本机收到来信时先显示正文。')
  ).toEqual({
    text: '标题|本机收到[-新信-]{+来信+}时先显示正文。',
    changes: 1,
    added: 1,
    removed: 1
  })
})

it('counts each block, and puts a block that went where it was', () => {
  expect(
    compare('甲甲甲\n\n乙乙乙\n\n丙丙丙', '甲甲甲\n\n丙丙丙\n\n丁丁丁\n\n戊戊戊')
  ).toMatchObject({
    text: '甲甲甲|[-乙乙乙-]丙丙丙|{+丁丁丁+}|{+戊戊戊+}',
    changes: 3
  })
})

it('compares the rows of a table and the items of a list by themselves', () => {
  const table = (cell: string): string =>
    `| 名称 | 说明 |\n| - | - |\n| 甲 | 旧的说明 |\n| 乙 | ${cell} |`
  expect(compare(table('第一版说明'), table('第二版说明')).text.replace(/\n/g, '')).toBe(
    '|名称说明甲旧的说明乙[-第一-]{+第二+}版说明'
  )
  expect(compare('- 一个\n- 两个', '- 一个\n- 新的\n- 两个')).toMatchObject({
    added: 1,
    removed: 0
  })
})

it('does not write into code or half of a formula', () => {
  expect(compare('```ts\nlet a = 1\n```', '```ts\nlet a = 2\n```')).toMatchObject({
    changes: 1,
    added: 1,
    removed: 1
  })
  expect(compare('面积是 $$x^2$$ 吗', '面积是 $$x^3$$ 吗')).toMatchObject({ added: 1, removed: 1 })
})

it('marks the same places in the text as it is, without what went', () => {
  const { tree, marked } = compareMarkdown(
    '# 标题\n\n甲甲甲\n\n丁丁丁\n\n乙乙乙\n\n丙丙丙\n\n```ts\nlet a = 1\n```\n\n末尾',
    '# 标题\n\n甲甲甲改\n\n丁丁丁\n\n丙丙丙\n\n```ts\nlet a = 2\n```\n\n末尾',
    { titleLine: 1, removedProperties: {}, noteOnRemoved: (count) => `(${count})` }
  )
  expect(shown(marked.children)).toBe('标题|甲甲甲改丁丁丁|(1)丙丙丙|let a = 2\n末尾')
  const numbers = (nodes: Root['children']): unknown[] =>
    nodes.flatMap((node) => (node.type === 'element' ? (node.properties.dataOrcaChange ?? []) : []))
  expect(numbers(marked.children)).toEqual(['0', '1', '2'])
  expect(numbers(tree.children)).toEqual(['0', '1', '2'])
})

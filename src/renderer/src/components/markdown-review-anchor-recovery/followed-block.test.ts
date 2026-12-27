// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { followBlockKey, nearestBlockKey } from './followed-block'

const before = '# 标题\n\n甲\n\n同一句\n\n乙一\n乙二\n\n同一句\n\n丙'

describe('the block a note is being written on', () => {
  it.each([
    ['写在前面', `先看这里\n\n再看这里\n\n${before}`, 'p:7-8', 'p:11-12'],
    ['写在后面', `${before}\n\n丁`, 'p:7-8', 'p:7-8'],
    ['前后都写', `先\n\n${before.replace('丙', '丙\n\n丁')}`, 'p:3-3', 'p:5-5'],
    ['前面删掉一段', before.replace('甲\n\n', ''), 'p:7-8', 'p:5-6'],
    ['相同的两句，前面插一段', `先\n\n${before}`, 'p:10-10', 'p:12-12'],
    ['相同的两句，中间插一段', before.replace('乙一', '新\n\n乙一'), 'p:5-5', 'p:5-5'],
    ['同一行的第二格', `先\n\n${before}`, 'pre:12-12:30', 'pre:14-14:30'],
    ['改写了这一段', before.replace('乙一\n乙二', '全改了\n乙二'), 'p:7-8', 'p:7-8'],
    ['删掉了这一段', before.replace('乙一\n乙二\n\n', ''), 'p:7-8', 'p:7-7'],
    ['删掉了最后一段', before.replace('\n\n丙', '\n'), 'p:12-12', 'p:10-10'],
    ['全删了', '', 'p:12-12', 'p:1-1']
  ])('%s', (_what, after, key, followed) => {
    expect(followBlockKey(before, after, key)).toBe(followed)
  })

  it('is the innermost block at those lines when it was written anew, and else the nearest', () => {
    document.body.innerHTML = [
      [
        'blockquote:3-6',
        3,
        6,
        '<i data-annotation-block-key="p:3-4" data-source-line="3" data-source-end-line="4"></i>'
      ],
      ['p:9-9', 9, 9, '']
    ]
      .map(
        ([key, start, end, inside]) =>
          `<div data-annotation-block-key="${key}" data-source-line="${start}" data-source-end-line="${end}">${inside}</div>`
      )
      .join('')
    expect(nearestBlockKey(document.body, 'p:3-3')).toBe('p:3-4')
    expect(nearestBlockKey(document.body, 'p:8-8')).toBe('p:9-9')
    expect(nearestBlockKey(document.createElement('div'), 'p:8-8')).toBeNull()
  })
})

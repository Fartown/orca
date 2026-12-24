// @vitest-environment happy-dom
import { expect, test } from 'vitest'
import { isDrawnInReading } from './drawn-in-reading'

const DRAWN = [
  '```svg\n<svg xmlns="http://www.w3.org/2000/svg"/>\n```',
  '~~~ Mermaid\nflowchart LR\n  A --> B\n~~~',
  '- 列表里\n\n  ```html-box\n  <p>页面</p>\n  ```',
  '<whiteboard type="svg" path="@./a.svg"></whiteboard>',
  '一段字里 <html5-block path="a.html"></html5-block> 有一个',
  '<whiteboard token="boardcn1"></whiteboard>',
  '<callout emoji="💡">一句话</callout>',
  '<grid>\n<column width-ratio="0.5">\n\n左\n\n</column>\n</grid>',
  '| 甲 |\n| --- |\n| <span style="color: rgb(216,57,49)">红</span> |',
  '**<u>下划线</u>**',
  '<div align="center">\n\n## 居中\n\n</div>',
  '<p align="right">靠右</p>',
  '<img src="a.png" width="200"/>',
  '- 项\n\n  <table><tr><td>甲</td></tr></table>',
  '<table>\n<tr>\n<td>\n\n甲\n\n</td>\n</tr>\n</table>',
  '[![图](a.png)](https://example.com)\n\n<img src="b.png">'
]

const PLAIN = [
  '',
  '# 标题\n\n![图](a.png)\n\n- [ ] 一项 `<callout>`\n',
  '```html\n<callout emoji="💡">一句话</callout>\n<img src="a.png" width="1">\n```',
  '````md\n```svg\n<svg/>\n```\n````',
  '写法是 `<whiteboard>`、\\<grid>、`<table>` 和 `<u>`',
  '    <img src="a.png" width="200"/>',
  '---\ntitle: <u>标题</u>\n---\n\n正文',
  '<!-- <callout>注释里的</callout> -->\n\nMap<string, number>',
  '```mermaid\nflowchart LR'
]

test('a document is read first only when its editor would show tags or source', () => {
  expect(DRAWN.filter((content) => !isDrawnInReading(content))).toEqual([])
  expect(PLAIN.filter((content) => isDrawnInReading(content))).toEqual([])
})

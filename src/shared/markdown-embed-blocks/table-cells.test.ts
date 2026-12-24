import { expect, it } from 'vitest'
import { CELL_ATTRIBUTES, styleTableCells } from './table-cells'

const [[, allowed]] = CELL_ATTRIBUTES

it('gives a cell the color and the place it is written with, in a style that is let through', () => {
  const html = styleTableCells(
    '<table><colgroup><col width="150"/></colgroup><tr><th background-color="light-gray">a</th><td colspan="2" background-color="rgb(200,230,255)" vertical-align="Middle">b</td><td background-color="red">c</td></tr></table>'
  )
  expect(html).toBe(
    '<table><colgroup><col width="150"/></colgroup><tr><th style="--cell-fill:rgba(245,246,247,0.9);--cell-fill-dark:rgba(41,41,41,0.6)" background-color="light-gray">a</th><td style="--cell-fill:rgb(200,230,255);--cell-fill-dark:rgba(200,230,255,0.25);vertical-align:middle" colspan="2" background-color="rgb(200,230,255)" vertical-align="Middle">b</td><td background-color="red">c</td></tr></table>'
  )
  for (const [, style] of html.matchAll(/style="([^"]*)"/g)) {
    expect(style).toMatch(allowed)
  }
})

it('lets no other style through on a cell', () => {
  for (const style of [
    'position:fixed',
    'vertical-align:middle;position:fixed',
    '--cell-fill:url(https://example.com/a.png);--cell-fill-dark:#000000',
    '--cell-fill:var(--x);--cell-fill-dark:var(--x)',
    '--cell-fill:#ffffff;--cell-fill-dark:#000000;} body { display: none'
  ]) {
    expect(style).not.toMatch(allowed)
  }
  expect(styleTableCells('<td background-color="red;position:fixed" vertical-align="x">')).toBe(
    '<td background-color="red;position:fixed" vertical-align="x">'
  )
})

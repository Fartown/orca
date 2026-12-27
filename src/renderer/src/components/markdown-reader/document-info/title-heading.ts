/** The heading above the line about the document; the editor has that line in a host of its own. */
export function titleIn(body: HTMLElement): HTMLElement | null {
  const info = body.querySelector('.markdown-reader-info')
  const before = info?.previousElementSibling ?? info?.parentElement?.previousElementSibling
  return before instanceof HTMLElement && before.tagName === 'H1'
    ? before
    : (before?.querySelector('h1') ?? null)
}

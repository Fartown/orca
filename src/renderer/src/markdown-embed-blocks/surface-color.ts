/** The colour an element sits on, so a picture made of it looks the way it does in the document. */
export function surfaceColor(element: Element): string | undefined {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (color && color !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(color)) {
      return color
    }
  }
  return undefined
}

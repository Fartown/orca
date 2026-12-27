/** The colour an element sits on, so a picture made of it looks the way it does in the document. */
export function surfaceColor(element: Element): string | undefined {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!context) {
    return undefined
  }
  const behind: string[] = []
  for (let node: Element | null = element; node; node = node.parentElement) {
    behind.unshift(getComputedStyle(node).backgroundColor)
  }
  // Many surfaces only tint the one under them; painted onto a pixel, the browser mixes them.
  for (const color of behind) {
    context.fillStyle = color
    context.fillRect(0, 0, 1, 1)
  }
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data
  return alpha === 255 ? `rgb(${red}, ${green}, ${blue})` : undefined
}

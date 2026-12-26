let context: CanvasRenderingContext2D | null | undefined

/** How wide the large title is in one line. */
export function largeTitleWidth(title: string, size: number): number {
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) {
    return Infinity
  }
  context.font = `700 ${size}px ${getComputedStyle(document.body).fontFamily}`
  return context.measureText(title).width
}

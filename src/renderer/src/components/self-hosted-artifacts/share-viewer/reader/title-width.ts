let context: CanvasRenderingContext2D | null | undefined

/** Whether the large title fits between the two ends of the bar in one line. */
export function fitsTitleBar(title: string, room: number): boolean {
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) {
    return false
  }
  context.font = `700 34px ${getComputedStyle(document.body).fontFamily}`
  return context.measureText(title).width <= room
}

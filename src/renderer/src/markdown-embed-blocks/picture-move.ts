export const OPENING = { duration: 240, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
export const CLOSING = {
  ...OPENING,
  duration: 180,
  direction: 'reverse',
  fill: 'forwards'
} as const

/** The picture grows out of the text, or goes back into it; all around it fades. */
export function playMove(
  options: KeyframeAnimationOptions & { duration: number },
  thumbnail: Element,
  { surface, canvas, layer }: Record<'surface' | 'canvas' | 'layer', HTMLElement>
): Promise<unknown> {
  const from = thumbnail.getBoundingClientRect()
  const { left, top } = canvas.getBoundingClientRect()
  const scale = from.width / layer.offsetWidth
  const transform = `translate(${from.left - left}px, ${from.top - top}px) scale(${scale})`
  const clear = { backgroundColor: 'transparent', boxShadow: 'none' }
  // Else there would be two of it.
  thumbnail.animate({ visibility: ['hidden', 'hidden'] }, options.duration)
  const around: Element[] = []
  for (let part: Element | null = canvas; part && part !== surface; part = part.parentElement) {
    around.push(part)
  }
  for (const part of around) {
    part.animate({ overflow: ['visible', 'visible'] }, options.duration)
  }
  for (const ground of [surface, ...around]) {
    ground.animate([{ offset: 0, ...clear }], options)
    for (const part of ground === canvas ? [] : ground.children) {
      if (!around.includes(part)) {
        part.animate({ opacity: [0, 1] }, options)
      }
    }
  }
  return layer.animate([{ offset: 0, transform }], options).finished
}

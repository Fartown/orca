/** The blocks that fill the window now. */
const surfaces = new Set<Element>()

export function holdFillingSurface(surface: Element): () => void {
  surfaces.add(surface)
  return () => surfaces.delete(surface)
}

/** The rows those blocks are in, which a list that drops rows out of sight has to keep. */
export function fillingRowIndexes(): number[] {
  return Array.from(surfaces, (surface) =>
    Number.parseInt(surface.closest('[data-index]')?.getAttribute('data-index') ?? '')
  ).filter(Number.isInteger)
}

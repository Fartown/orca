import { useLayoutEffect, type RefObject } from 'react'
import { moveWholeAround } from '../../../shared/markdown-embed-blocks/whole-moves'
import { holdPageGrounds } from './page-ground'

/** Lets the block at `ref`, and all that is around it, trade places with others and still go on. */
export function useWholeMoves(ref: RefObject<Element | null>): void {
  useLayoutEffect(() => {
    const block = ref.current
    const root = block?.closest('.markdown-body')
    if (block && root) {
      moveWholeAround(block, root, holdPageGrounds)
    }
  }, [ref])
}

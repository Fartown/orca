import { lazyModule } from './lazy-module'
import { loadBoard } from './load-board'

/** The canvas's code, loaded with the first drawing a document shows. */
export const useBoardModule = lazyModule(loadBoard)

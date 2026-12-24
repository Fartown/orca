import type * as BoardFile from './board/Board'
import { importShareViewerFile } from './share-viewer-files'

export const loadBoard = (): Promise<typeof BoardFile> => importShareViewerFile('board')

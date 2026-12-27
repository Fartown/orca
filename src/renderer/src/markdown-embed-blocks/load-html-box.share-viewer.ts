import type * as HtmlBoxFile from './HtmlBoxEmbedBlock'
import { importShareViewerFile } from './share-viewer-files'

export const loadHtmlBox = (): Promise<typeof HtmlBoxFile> => importShareViewerFile('html-box')

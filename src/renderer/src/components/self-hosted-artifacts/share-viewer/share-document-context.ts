import { createContext, type ReactNode } from 'react'

/** The heading that is the title of the document, and what goes below it. */
export type ShareTitle = { line: number; tip: string | undefined; below: ReactNode }
export const ShareTitleContext = createContext<ShareTitle | null>(null)

/** How large the images are, by what the document calls them, before they are there. */
export const ShareImageSizesContext = createContext<Record<string, [number, number]>>({})

/** Goes to a heading, footnote or other anchor of the document. */
export const ShareAnchorContext = createContext<(anchor: string) => void>(() => {})

/** Shows another document of the share in the place of this one; false for one that has to load as a page. */
export const ShareOpenContext = createContext<(url: URL) => boolean>(() => false)

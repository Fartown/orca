// Kept free of navigation imports: every chat Markdown surface loads this.
import { createContext, useCallback, useContext } from 'react'

export type OpenSessionLink = (target: string) => boolean

/** Opens a link target that names a session and says so; undefined outside a session screen. */
export const MobileSessionLinkOpenContext = createContext<OpenSessionLink | undefined>(undefined)

type OpenFile = (pathText: string) => void

/** A chat's file opener that first lets a session link open its session: link targets with no web scheme arrive as file paths. */
export function useSessionLinkAwareOpenFile(openFile: OpenFile | undefined): OpenFile | undefined {
  const openLink = useContext(MobileSessionLinkOpenContext)
  const aware = useCallback<OpenFile>(
    (pathText) => {
      if (!openLink?.(pathText)) {
        openFile?.(pathText)
      }
    },
    [openLink, openFile]
  )
  // A surface that opens no files keeps its paths plain.
  return openLink && openFile ? aware : openFile
}

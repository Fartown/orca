import { createContext, useContext } from 'react'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { useMobileNativeChatFileSearch } from '../session/native-chat/composer/attachments/use-mobile-native-chat-file-search'
import type { MentionFileSearch } from './use-mention-file-query'

type SearchScope = { client: RpcClient | null; worktreeId: string }
export const ComposerFileSearchContext = createContext<SearchScope | null>(null)
const inactive: SearchScope = { client: null, worktreeId: '' }

/** The main composer and each queue editor own independent debounces, results and selections. */
export function useComposerFileSearch(
  filePaths: readonly string[],
  onNeedFiles?: MentionFileSearch
) {
  const scope = useContext(ComposerFileSearchContext)
  const search = useMobileNativeChatFileSearch(scope ?? inactive)
  return scope
    ? { filePaths: search.nativeChatFilePaths, onNeedFiles: search.loadNativeChatFiles }
    : { filePaths, onNeedFiles }
}

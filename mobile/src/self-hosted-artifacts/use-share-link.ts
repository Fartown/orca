import { serveNativeShareLink } from './native-share-link'
import { openExternalLink } from '../platform/external-links/external-link'

export type ShareLinkActions = {
  openPrivateLink: ((url: string) => Promise<boolean>) | null
  share: ((url: string) => Promise<void>) | null
}

export function useShareLink(): ShareLinkActions {
  return {
    openPrivateLink: openExternalLink,
    share: async (url: string) => {
      await serveNativeShareLink({ url })
    }
  }
}

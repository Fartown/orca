import { useNativeVerbs } from '../mobile-web-shell/bridge/native-capabilities/use-native-verbs'
import type { ShareLinkActions } from './use-share-link'

export function useShareLink(): ShareLinkActions {
  const verbs = useNativeVerbs()
  return {
    openPrivateLink: verbs.openPrivateLink,
    share: verbs.canShareLinks ? verbs.shareLink : null
  }
}

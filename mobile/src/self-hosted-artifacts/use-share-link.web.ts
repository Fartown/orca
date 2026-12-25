import { useNativeVerbs } from '../mobile-web-shell/bridge/native-capabilities/use-native-verbs'

export function useShareLink() {
  const verbs = useNativeVerbs()
  return verbs.canShareLinks ? verbs.shareLink : null
}

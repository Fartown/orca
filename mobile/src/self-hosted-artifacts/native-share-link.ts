import { Share } from 'react-native'
import { isBridgeExternalLinkUrl } from '../mobile-web-shell/bridge/protocol/bridge-caps'
import { linkOpenParamsSchema } from '../mobile-web-shell/bridge/native-capabilities/bridge-native-verbs'

export async function serveNativeShareLink(params: unknown) {
  const { url } = linkOpenParamsSchema.parse(params)
  if (!/^https?:\/\//i.test(url) || !isBridgeExternalLinkUrl(url)) {
    throw new Error('Invalid share URL')
  }
  await Share.share({ message: url })
  return {}
}

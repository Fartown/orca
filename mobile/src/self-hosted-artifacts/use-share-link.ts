import { serveNativeShareLink } from './native-share-link'

export function useShareLink() {
  return async (url: string) => {
    await serveNativeShareLink({ url })
  }
}

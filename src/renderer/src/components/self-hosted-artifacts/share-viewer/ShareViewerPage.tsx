import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Toaster, toast } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { EmbedSurfaceContext } from '@/markdown-embed-blocks/embed-surface'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { pushShareUrl } from './reader/share-history'
import { markShareReturn } from './reader/share-place-storage'
import { useShareThemeIsDark } from './reader/share-theme'
import { ShareReader } from './reader/ShareReader'
import { shareDocumentHref } from './reader/use-share-documents'
import { SHARE_EMBED_SURFACE } from './share-embed-surface'
import { ShareOpenContext } from './share-document-context'
import { ShareCommentsProvider } from './share-viewer-comments-state'
import { ShareDarkContext } from './share-viewer-markdown-components'
import { ShareHtmlViewer } from './ShareHtmlViewer'
import { ShareImageViewerProvider } from './ShareImageViewer'
import { readShareDocument, type ShareDocument } from './viewer-document'

const MARKDOWN_PATH = /\.(?:md|mdx|markdown)$/i

/** Another document of this share, out of the page that its address serves. */
async function loadShareDocument(url: string): Promise<ShareDocument | null> {
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(20_000)
    })
    return response.ok
      ? readShareDocument(new DOMParser().parseFromString(await response.text(), 'text/html'))
      : null
  } catch {
    return null
  }
}

export function ShareViewerPage({
  document: opened
}: {
  document: ShareDocument
}): React.JSX.Element {
  const t = useTranslate()
  const isDark = useShareThemeIsDark()
  const [shown, setShown] = useState({ document: opened, path: window.location.pathname })
  const latest = useRef(0)
  const { document: shared, path } = shown
  useEffect(() => {
    if (shared.html) {
      window.document.title = shared.title
    }
  }, [shared])

  const load = useCallback(
    async (url: string, enter: () => Promise<void>): Promise<void> => {
      const order = ++latest.current
      const next = await loadShareDocument(url)
      if (order !== latest.current) {
        return
      }
      if (!next || next.html) {
        toast.error(
          t('markdownReader.page.openFailed', 'The document did not open. Is the link still on?')
        )
        return
      }
      // Its comments and its place in the text go by the address, so that is first.
      await enter()
      setShown({ document: next, path: new URL(url, window.location.href).pathname })
    },
    [t]
  )
  const goTo = useCallback((url: string): void => void load(url, () => pushShareUrl(url)), [load])
  const onBack = useEffectEvent((): void => {
    const { pathname, href } = window.location
    if (pathname !== path) {
      markShareReturn()
      void load(href, async () => {})
    }
  })
  useEffect(() => {
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [])
  const open = useCallback(
    (document: MarkdownDocument): void => goTo(shareDocumentHref(document.relativePath)),
    [goTo]
  )
  const openLink = useMemo(() => {
    const [, token] = path.split('/')
    return (url: URL): boolean => {
      if (
        url.origin !== window.location.origin ||
        !url.pathname.startsWith(`/${token}/`) ||
        !MARKDOWN_PATH.test(url.pathname) ||
        url.search !== ''
      ) {
        return false
      }
      goTo(url.pathname + url.hash)
      return true
    }
  }, [path, goTo])

  return (
    <ShareCommentsProvider key={path} html={shared.html} sourceVersion={shared.sourceVersion}>
      <ShareImageViewerProvider>
        {shared.html ? (
          <ShareHtmlViewer document={shared} />
        ) : (
          <EmbedSurfaceContext value={SHARE_EMBED_SURFACE}>
            <TooltipProvider>
              <ShareDarkContext value={isDark}>
                <ShareOpenContext value={openLink}>
                  <ShareReader document={shared} onOpen={open} />
                </ShareOpenContext>
              </ShareDarkContext>
            </TooltipProvider>
          </EmbedSurfaceContext>
        )}
      </ShareImageViewerProvider>
      <Toaster theme={isDark ? 'dark' : 'light'} position="bottom-center" />
    </ShareCommentsProvider>
  )
}

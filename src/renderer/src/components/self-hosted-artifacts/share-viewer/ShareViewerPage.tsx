import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { EmbedSurfaceContext } from '@/markdown-embed-blocks/embed-surface'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { pushShareUrl } from './reader/share-history'
import { markShareReturn } from './reader/share-place-storage'
import { useShareThemeIsDark } from './reader/share-theme'
import { ShareReader } from './reader/ShareReader'
import { shareDocumentHref } from './reader/use-share-documents'
import { SHARE_EMBED_SURFACE } from './share-embed-surface'
import { ShareOpenContext } from './share-document-context'
import { Toaster } from './share-toast'
import { useSharedRevision } from './use-shared-revision'
import { ShareCommentsProvider } from './share-viewer-comments-state'
import { ShareDarkContext } from './share-viewer-markdown-components'
import { ShareHtmlViewer } from './ShareHtmlViewer'
import { readShareDocument, type ShareDocument } from './viewer-document'
import { hasShareMath, loadShareMath } from './viewer-katex-shim'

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
  const [shown, setShown] = useState({
    document: opened,
    path: window.location.pathname,
    // The document that is read, opened once more, starts from its top again.
    visit: 0
  })
  const latest = useRef(0)
  const [isOpening, setIsOpening] = useState(false)
  const { document: shared, path, visit } = shown
  useEffect(() => {
    if (shared.html) {
      window.document.title = shared.title
    }
  }, [shared])

  const load = useCallback(
    async (url: string, enter: () => Promise<void>): Promise<void> => {
      const order = ++latest.current
      setIsOpening(true)
      const next = await loadShareDocument(url)
      if (order !== latest.current) {
        return
      }
      setIsOpening(false)
      if (!next || next.html) {
        toast.error(
          t('markdownReader.page.openFailed', 'The document did not open. Is the link still on?')
        )
        return
      }
      // Its comments and its place in the text go by the address, so that is first.
      await enter()
      setShown({
        document: next,
        path: new URL(url, window.location.href).pathname,
        visit: order
      })
      if (!readPrefersReducedMotion()) {
        requestAnimationFrame(() =>
          document
            .querySelector('.orca-share-body')
            ?.animate({ opacity: [0, 1] }, { duration: 160 })
        )
      }
    },
    [t]
  )
  const revision = useSharedRevision(path)
  const changedAt = revision?.document
  const isText = !shared.html
  useEffect(() => {
    if (changedAt === undefined || !isText) {
      return
    }
    // The text that is read is replaced where it is; an address that opens another one comes first.
    const order = latest.current
    void loadShareDocument(path).then(async (next) => {
      if (next && hasShareMath(next.markdown)) {
        await loadShareMath().catch(() => undefined)
      }
      if (next && !next.html && order === latest.current) {
        setShown((prior) =>
          prior.path === path && prior.document.sourceVersion !== next.sourceVersion
            ? { ...prior, document: next }
            : prior
        )
      }
    })
  }, [changedAt, path, isText])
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
        url.search !== '' ||
        // The browser itself goes to another section of the same text.
        (url.pathname === path && url.hash !== '')
      ) {
        return false
      }
      goTo(url.pathname + url.hash)
      return true
    }
  }, [path, goTo])

  return (
    <ShareCommentsProvider
      key={`${visit} ${path}`}
      html={shared.html}
      sourceVersion={shared.sourceVersion}
      changedAt={revision?.comments}
    >
      {shared.html ? (
        <ShareHtmlViewer document={shared} />
      ) : (
        <EmbedSurfaceContext value={SHARE_EMBED_SURFACE}>
          <TooltipProvider>
            <ShareDarkContext value={isDark}>
              <ShareOpenContext value={openLink}>
                <ShareReader document={shared} revision={revision} onOpen={open} />
              </ShareOpenContext>
            </ShareDarkContext>
          </TooltipProvider>
        </EmbedSurfaceContext>
      )}
      {isOpening ? <div className="orca-share-loading" /> : null}
      <Toaster />
    </ShareCommentsProvider>
  )
}

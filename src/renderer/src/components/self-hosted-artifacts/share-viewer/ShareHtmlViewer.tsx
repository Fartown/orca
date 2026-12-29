import { useEffect, useRef, useState } from 'react'
import { HtmlCommentPanel } from '../html-comments/HtmlCommentPanel'
import { useShareThemeIsDark } from './reader/share-theme'
import { followHtmlTheme } from './share-html-theme'
import { ShareViewerHeader } from './ShareViewerHeader'
import { useShareComments } from './share-viewer-comments-state'
import type { ShareDocument } from './viewer-document'

function originalUrl(): string {
  const url = new URL(window.location.href)
  url.searchParams.set('raw', '1')
  return url.href
}

export function ShareHtmlViewer({
  document: shared
}: {
  document: ShareDocument
}): React.JSX.Element {
  const { available, comments, submit, editComment, deleteComment } = useShareComments()
  const isDark = useShareThemeIsDark()
  const [raw] = useState(originalUrl)
  const frame = useRef<HTMLIFrameElement>(null)
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    const doc = generation ? frame.current?.contentDocument : null
    const child = doc?.defaultView
    if (!child || !doc) {
      return
    }
    const mirrorHash = (): void => {
      const url = new URL(window.location.href)
      url.hash = child.location.hash
      history.replaceState(null, '', url)
    }
    const followHash = (): void => {
      if (child.location.hash !== location.hash) {
        child.location.hash = location.hash
      }
    }
    const followLink = (event: MouseEvent): void => {
      const link = event.target instanceof child.Element ? event.target.closest('a[href]') : null
      if (
        !link ||
        event.defaultPrevented ||
        event.button ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        link.hasAttribute('download') ||
        (link.getAttribute('target') && link.getAttribute('target') !== '_self')
      ) {
        return
      }
      let url: URL
      try {
        url = new URL(link.getAttribute('href')!, doc.baseURI)
      } catch {
        return
      }
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        (url.pathname === location.pathname &&
          url.search === child.location.search &&
          url.origin === location.origin)
      ) {
        return
      }
      event.preventDefault()
      location.assign(url)
    }
    const stopTheme = followHtmlTheme(doc, child)
    child.addEventListener('hashchange', mirrorHash)
    window.addEventListener('hashchange', followHash)
    doc.addEventListener('click', followLink)
    return () => {
      stopTheme()
      child.removeEventListener('hashchange', mirrorHash)
      window.removeEventListener('hashchange', followHash)
      doc.removeEventListener('click', followLink)
    }
  }, [generation])

  return (
    <div className="flex h-dvh flex-col">
      <ShareViewerHeader document={shared} original={raw} />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* oxlint-disable-next-line react/iframe-missing-sandbox -- The shared page runs as its author wrote it, and notes need its document; the share server's CSP confines it. */}
        <iframe
          ref={frame}
          title={shared.title}
          className="min-w-0 flex-1 border-0"
          style={{ backgroundColor: 'Canvas', colorScheme: isDark ? 'dark' : 'light' }}
          src={raw}
          onLoad={(event) => {
            const current = event.currentTarget
            const url = current.contentDocument?.location
            if (!url || url.pathname !== location.pathname) {
              setGeneration(0)
              if (url && url.origin === location.origin) {
                location.replace(url.href)
              }
              return
            }
            setGeneration((n) => n + 1)
          }}
        />
        {generation > 0 && available ? (
          <HtmlCommentPanel
            key={generation}
            webviewRef={frame}
            comments={comments}
            onSubmit={submit}
            onEdit={(original, body, position) =>
              editComment(original.id, body, original.updatedAt ?? original.createdAt, position)
            }
            onDelete={(original) =>
              deleteComment(original.id, original.updatedAt ?? original.createdAt)
            }
            shared
            file={location.pathname}
          />
        ) : null}
      </div>
    </div>
  )
}

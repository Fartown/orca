import type React from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  connectHtmlBox,
  type HtmlBoxConnection
} from '../../../shared/markdown-embed-blocks/html-box-connection'
import {
  buildHtmlBoxDocument,
  htmlBoxTheme
} from '../../../shared/markdown-embed-blocks/html-box-document'
import {
  HTML_BOX_FRAME_NAME,
  type HtmlBoxGuestMessage
} from '../../../shared/markdown-embed-blocks/html-box-messages'
import type { HtmlBoxTraits } from '../../../shared/markdown-embed-blocks/html-box-page'
import { readHtmlBoxStorage } from '../../../shared/markdown-embed-blocks/html-box-storage'
import { newNativeChatVisualChannel } from '../../../shared/native-chat/visuals/native-chat-visual-shell'
import type { NativeChatVisualTheme } from '../../../shared/native-chat/visuals/native-chat-visual-theme'

/** How long a page that never reports a height, like one fixed to a screen, stays behind the spinner. */
const SHOW_ANYWAY_MS = 1_500

type HtmlBoxFrameEvents = {
  onHeight: (height: number) => void
  /** The page has something to look at. */
  onShown: () => void
  onLeft: () => void
  onEscape: () => void
  onPointer: (over: boolean) => void
}

/** One run of an html-box page, in a frame that shares nothing with the app. */
export function HtmlBoxFrame({
  page,
  traits,
  theme,
  filling,
  shown,
  ...events
}: HtmlBoxFrameEvents & {
  page: Document
  traits: HtmlBoxTraits
  theme: NativeChatVisualTheme
  /** The frame fills the window instead of its place in the document. */
  filling: boolean
  shown: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const connection = useRef<HtmlBoxConnection | null>(null)
  const live = useRef(events)
  useLayoutEffect(() => {
    live.current = events
  })
  // Written once: later themes reach the running page as messages, so it never starts over.
  const [built] = useState(() => {
    const channel = newNativeChatVisualChannel()
    return {
      channel,
      html: buildHtmlBoxDocument({
        page,
        traits,
        channel,
        theme,
        storage: readHtmlBoxStorage(),
        surface: {}
      })
    }
  })

  // Before paint, and so before the frame's document can say anything.
  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!frame) {
      return
    }
    let showing: number | undefined
    const onMessage = (message: HtmlBoxGuestMessage): void => {
      if (message.kind === 'ready') {
        window.clearTimeout(showing)
        showing = window.setTimeout(() => live.current.onShown(), SHOW_ANYWAY_MS)
      } else if (message.kind === 'height') {
        live.current.onHeight(message.height)
        live.current.onShown()
      } else if (message.kind === 'open-link') {
        openAppHttpLink(message.url)
      } else if (message.kind === 'escape') {
        live.current.onEscape()
      } else if (message.kind === 'pointer') {
        live.current.onPointer(message.over)
      }
    }
    const link = connectHtmlBox(frame, built.channel, {
      onMessage,
      onLeft: () => live.current.onLeft()
    })
    connection.current = link
    return () => {
      window.clearTimeout(showing)
      connection.current = null
      link.close()
    }
  }, [built])

  useEffect(() => {
    connection.current?.post({ kind: 'theme', ...htmlBoxTheme(traits, theme) })
  }, [theme, traits])
  useEffect(() => {
    connection.current?.post({ kind: 'filling', on: filling })
  }, [filling])

  return (
    <iframe
      ref={frameRef}
      name={HTML_BOX_FRAME_NAME}
      title={traits.title ?? t('markdownEmbedBlocks.webPage', 'Web page')}
      srcDoc={built.html}
      onLoad={() => connection.current?.loaded()}
      // Never allow-same-origin: without an origin of its own the page cannot reach the app's.
      sandbox="allow-scripts allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox allow-pointer-lock"
      allow="fullscreen *; autoplay *; encrypted-media *; picture-in-picture *"
      referrerPolicy="no-referrer"
      className={cn(
        'absolute inset-0 block size-full border-0',
        // A page that brings its own colours was written for white paper.
        !traits.followsTheme && theme.colorScheme === 'dark' && 'bg-white',
        !shown && 'invisible'
      )}
      style={{ colorScheme: traits.followsTheme ? theme.colorScheme : 'light' }}
    />
  )
}

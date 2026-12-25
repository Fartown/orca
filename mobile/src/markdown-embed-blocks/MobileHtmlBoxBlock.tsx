import { useContext, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ActivityIndicator } from 'react-native'
import { HTML_BOX_LANGUAGE } from '../../../src/shared/markdown-embed-blocks/embed-language'
import { useMobileNativeChatVisualFrameGrant } from '../session/native-chat/visual/use-mobile-native-chat-visual-frame-grant'
import { spacing } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type * as PageEngine from './html-box/page-engine'
import { roomForPage } from './html-box/page-place'
import { MobileEmbedFileBlock } from './MobileEmbedFileBlock'
import { MobileEmbedGuard } from './MobileEmbedGuard'
import { MobileEmbedDocumentContext } from './mobile-embed-document'

type Engine = typeof PageEngine

/** A web page running where it is written; `fallback` where a page has no frame to run in. */
export function MobileHtmlBoxBlock({ source, fallback }: { source: string; fallback: ReactNode }) {
  const hasFrame = useMobileNativeChatVisualFrameGrant()
  const isRead = useContext(MobileEmbedDocumentContext) !== null
  const [engine, setEngine] = useState<Engine | 'missing' | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const runs = hasFrame && isRead && engine !== 'missing' && broken !== source
  useEffect(() => {
    if (runs) {
      import('./html-box/page-engine').then(setEngine, () => setEngine('missing'))
    }
  }, [runs])
  if (!runs) {
    return fallback
  }
  return engine ? (
    <MobileEmbedGuard onFault={() => setBroken(source)}>
      <engine.MobileHtmlBoxStage source={source} />
    </MobileEmbedGuard>
  ) : (
    <PagePlace />
  )
}

/** A web page in a file beside the document; `fallback` where it could not run or be read. */
export function MobileHtmlBoxFileBlock({ path, fallback }: { path: string; fallback: ReactNode }) {
  const hasFrame = useMobileNativeChatVisualFrameGrant()
  return hasFrame ? (
    <MobileEmbedFileBlock
      language={HTML_BOX_LANGUAGE}
      path={path}
      place={<PagePlace />}
      draw={(text) => <MobileHtmlBoxBlock source={text} fallback={fallback} />}
      fallback={fallback}
    />
  ) : (
    fallback
  )
}

/** Where a page will be, as tall as pages start out. */
function PagePlace() {
  const colors = useMobileColors()
  return (
    <div style={PLACE_STYLE}>
      <ActivityIndicator size="small" color={colors.textMuted} />
    </div>
  )
}

const PLACE_STYLE: CSSProperties = {
  ...roomForPage(null),
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  marginBottom: spacing.sm
}

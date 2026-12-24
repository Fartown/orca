import { useContext, useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useMobileNativeChatVisualFrameGrant } from '../session/native-chat/visual/use-mobile-native-chat-visual-frame-grant'
import { spacing } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type * as HtmlBoxStage from './html-box/MobileHtmlBoxStage'
import { MobileEmbedDocumentContext } from './mobile-embed-files'

type StageModule = typeof HtmlBoxStage

/** A web page running where it is written; `fallback` where a page has no frame to run in. */
export function MobileHtmlBoxBlock({ source, fallback }: { source: string; fallback: ReactNode }) {
  const colors = useMobileColors()
  const hasFrame = useMobileNativeChatVisualFrameGrant()
  const isRead = useContext(MobileEmbedDocumentContext) !== null
  const [stage, setStage] = useState<StageModule | 'missing' | null>(null)
  const runs = hasFrame && isRead && stage !== 'missing'
  useEffect(() => {
    if (runs) {
      import('./html-box/MobileHtmlBoxStage').then(setStage, () => setStage('missing'))
    }
  }, [runs])
  if (!runs) {
    return fallback
  }
  return stage ? (
    <stage.MobileHtmlBoxStage key={source} source={source} />
  ) : (
    <View style={PLACE}>
      <ActivityIndicator size="small" color={colors.textMuted} />
    </View>
  )
}

const PLACE = {
  height: 240,
  marginBottom: spacing.sm,
  alignItems: 'center',
  justifyContent: 'center'
} as const

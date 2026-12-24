import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { Pressable, ScrollView, Text, View, type HostInstance } from 'react-native'
import { MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { MobileImageViewer } from '../files/media/presentation/MobileImageViewer'
import { pressedStyle, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { svgMarkupDataUri } from '../../../src/shared/file-preview/svg-document'
import type { MarkdownDiagramEmbedLanguage } from '../../../src/shared/markdown-embed-blocks/diagram-embed-language'
import type { DiagramStore } from '../../../src/shared/markdown-embed-blocks/diagram-store'
import { svgDiagrams } from '../../../src/shared/markdown-embed-blocks/svg-diagram-store'
import { pagePlantUmlDiagrams } from './page-plantuml-diagrams'

export type MobileDiagramEmbedBlockProps = {
  language: MarkdownDiagramEmbedLanguage
  source: string
  /** Prose base size, for the source shown when the fence cannot draw. */
  base: number
}

const TITLES: Record<MarkdownDiagramEmbedLanguage, string> = { svg: 'SVG', plantuml: 'PlantUML' }
const DIAGRAMS: Record<MarkdownDiagramEmbedLanguage, DiagramStore> = {
  svg: svgDiagrams,
  plantuml: pagePlantUmlDiagrams
}

/** A `svg` or `plantuml` fence on the phone, in the frame a Mermaid diagram sits in. */
export const MobileDiagramEmbedBlock = memo(function MobileDiagramEmbedBlock({
  language,
  source,
  base
}: MobileDiagramEmbedBlockProps) {
  const styles = useThemedStyles(stylesSheet)
  const dark = useMobileColorScheme() === 'dark'
  const hostRef = useRef<HostInstance>(null)
  const [expanded, setExpanded] = useState(false)
  const diagrams = DIAGRAMS[language]
  // Until this scheme's drawing is ready, the other scheme's stays.
  const diagram = useSyncExternalStore(
    diagrams.subscribe,
    () => diagrams.read(source, dark) ?? diagrams.read(source, !dark)
  )
  useEffect(() => void diagrams.draw(source, dark), [dark, diagrams, source])

  const image = diagram && 'markup' in diagram ? diagram : null
  const reason = diagram && 'error' in diagram ? diagram.error : null
  const uri = useMemo(() => (image ? svgMarkupDataUri(image.markup) : null), [image])

  useLayoutEffect(() => {
    // react-native-web renders View as a div and forwards the ref to it.
    const host = hostRef.current
    if (!(host instanceof HTMLElement) || !image || !uri) {
      return
    }
    // An <img> never runs the markup, and it scales to the column like any picture.
    const picture = document.createElement('img')
    picture.src = uri
    picture.alt = TITLES[language]
    if (image.size) {
      picture.width = image.size.width
      picture.height = image.size.height
    }
    picture.style.cssText = 'display:block;max-width:100%;height:auto'
    host.replaceChildren(picture)
    return () => host.replaceChildren()
  }, [image, language, uri])

  if (diagram === null) {
    // Empty while the engine loads, as a Mermaid diagram's frame is.
    return (
      <MermaidFrame label={language}>
        <View style={styles.host} />
      </MermaidFrame>
    )
  }

  if (!image) {
    return (
      <MermaidFrame label={language}>
        {reason ? <Text style={[styles.reason, { fontSize: base - 1 }]}>{reason}</Text> : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.sourceScroll}
          testID="diagram-embed-source"
        >
          <Text style={[styles.sourceText, { fontSize: base - 1 }]}>{source}</Text>
        </ScrollView>
      </MermaidFrame>
    )
  }

  return (
    <MermaidFrame label={language} onExpand={() => setExpanded(true)}>
      {/* The header button is the accessible control; the drawing is a tap shortcut. */}
      <Pressable
        style={({ pressed }) => pressed && pressedStyle}
        accessible={false}
        onPress={() => setExpanded(true)}
      >
        <View ref={hostRef} style={styles.host} />
      </Pressable>
      {expanded ? (
        <MobileImageViewer
          uri={uri}
          size={image.size}
          upscale
          label={TITLES[language]}
          onClose={() => setExpanded(false)}
        />
      ) : null}
    </MermaidFrame>
  )
})

const stylesSheet = themedStyleSheet((colors) => ({
  host: { padding: spacing.sm },
  sourceScroll: { padding: spacing.sm },
  sourceText: { color: colors.textPrimary, fontFamily: type.code.fontFamily },
  reason: {
    color: colors.statusAmberText,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm
  }
}))

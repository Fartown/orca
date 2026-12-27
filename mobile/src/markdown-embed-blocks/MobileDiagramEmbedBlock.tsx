import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Pressable, ScrollView, Text, View, type HostInstance } from 'react-native'
import { ExpandedDiagram, MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { pressedStyle, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { svgDiagrams } from '../../../src/shared/markdown-embed-blocks/svg-diagram-store'
import { useDrawingImage } from './drawing-pictures'

export type MobileDiagramEmbedBlockProps = {
  source: string
  /** Prose base size, for the source shown when the fence cannot draw. */
  base: number
}

const LABEL = 'svg'
const TITLE = 'SVG'

/** A `svg` fence on the phone, in the frame a Mermaid diagram sits in. */
export const MobileDiagramEmbedBlock = memo(function MobileDiagramEmbedBlock({
  source,
  base
}: MobileDiagramEmbedBlockProps) {
  const styles = useThemedStyles(stylesSheet)
  const dark = useMobileColorScheme() === 'dark'
  const hostRef = useRef<HostInstance>(null)
  const [expanded, setExpanded] = useState(false)
  const diagram = useSyncExternalStore(svgDiagrams.subscribe, () => svgDiagrams.read(source, dark))
  useEffect(() => void svgDiagrams.draw(source, dark), [dark, source])

  const image = diagram && 'markup' in diagram ? diagram : null
  const uri = useDrawingImage(image?.markup ?? null)

  useLayoutEffect(() => {
    // react-native-web renders View as a div and forwards the ref to it.
    const host = hostRef.current
    if (!(host instanceof HTMLElement) || !image || !uri) {
      return
    }
    // An <img> never runs the markup, and it scales to the column like any picture.
    const picture = document.createElement('img')
    picture.src = uri
    picture.alt = TITLE
    picture.width = image.size.width
    picture.height = image.size.height
    picture.style.cssText = 'display:block;max-width:100%;height:auto'
    let isLatest = true
    const show = (): void => {
      if (isLatest) {
        host.replaceChildren(picture)
      }
    }
    if (host.firstChild) {
      // The picture before it stays until this one can be painted.
      picture.decode().then(show, show)
    } else {
      show()
    }
    return () => {
      isLatest = false
    }
  }, [image, uri])

  if (!image) {
    return (
      <MermaidFrame label={LABEL}>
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
    <MermaidFrame label={LABEL} onExpand={() => setExpanded(true)}>
      {/* The header button is the accessible control; the drawing is a tap shortcut. */}
      <Pressable
        style={({ pressed }) => pressed && pressedStyle}
        accessible={false}
        onPress={() => setExpanded(true)}
      >
        <View ref={hostRef} style={styles.host} />
      </Pressable>
      {expanded ? (
        <ExpandedDiagram svg={image.markup} label={TITLE} onClose={() => setExpanded(false)} />
      ) : null}
    </MermaidFrame>
  )
})

const stylesSheet = themedStyleSheet((colors) => ({
  host: { padding: spacing.sm },
  sourceScroll: { padding: spacing.sm },
  sourceText: { color: colors.textPrimary, fontFamily: type.code.fontFamily }
}))

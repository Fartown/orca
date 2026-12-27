import { useLayoutEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { svgMarkupDataUri } from '../../../src/shared/file-preview/svg-document'
import {
  onCanvas,
  pickCorners,
  widened
} from '../../../src/shared/markdown-embed-blocks/board/board-outline'
import {
  boardPicture,
  drawingMarkup
} from '../../../src/shared/markdown-embed-blocks/board/board-picture'
import {
  pickedText,
  pickedThings,
  type BoardPick
} from '../../../src/shared/markdown-embed-blocks/board/board-picks'
import { TransientToast, useTransientToast } from '../components/feedback/TransientToast'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useClipboardWriter } from '../platform/clipboard/clipboard'
import { MobileImageViewerActions } from '../session/native-chat/visual/MobileImageViewerActions'
import { pressedStyle, radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { MobileDrawnBoard } from './MobileBoardStage'

const BUTTON = 44
const OUTLINE_MARGIN = 3

/** The outline of a pick, and what can be done with it at the bottom of the screen. */
export function MobileBoardPick({
  board,
  pick,
  paper,
  bottom
}: {
  board: MobileDrawnBoard
  pick: BoardPick
  /** The colour put behind the drawing, which goes along with what is taken out of it. */
  paper: string | null
  bottom: number
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const clipboard = useClipboardWriter()
  const { message, showToast } = useTransientToast()
  const outlineRef = useRef<SVGPolygonElement>(null)
  const [taken, setTaken] = useState<{ text: string; uri: string } | null>(null)

  useLayoutEffect(() => {
    const { drawing } = boardPicture(board.root, pickedThings(pick, board.root))
    if (paper && drawing instanceof SVGElement) {
      drawing.style.background = paper
    }
    setTaken({ text: pickedText(pick, board), uri: svgMarkupDataUri(drawingMarkup(drawing)) })
  }, [board, paper, pick])

  useLayoutEffect(() => {
    const corners = pickCorners(pick, board)
    const follow = (): void => {
      const points = widened(onCanvas(corners, board.view.placement()), OUTLINE_MARGIN)
      outlineRef.current?.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '))
    }
    follow()
    return board.view.subscribe(follow)
  }, [board, pick])

  const copyText = (text: string): void => {
    void clipboard.writeText(text).then(
      () => showToast(t('common.copied', 'Copied')),
      () => showToast(t('components.agentLaunchNotice.copyFailed', "Couldn't copy"))
    )
  }
  const inset = bottom + spacing.lg
  return (
    <>
      <svg aria-hidden style={OUTLINE_STYLE}>
        <polygon
          ref={outlineRef}
          data-board-outline=""
          fill="none"
          stroke={colors.accentBlue}
          strokeWidth={2}
        />
      </svg>
      {taken ? (
        <div
          style={{ ...BAR_STYLE, bottom: spacing.lg }}
          onClick={(event) => event.stopPropagation()}
        >
          <View style={styles.bar}>
            {taken.text ? (
              <Pressable
                style={({ pressed }) => [styles.copy, pressed && pressedStyle]}
                onPress={() => copyText(taken.text)}
                accessibilityRole="button"
              >
                <Copy size={18} color={colors.textPrimary} strokeWidth={2} />
                <Text style={styles.copyText}>
                  {t('markdownEmbedBlocks.copyText', 'Copy text')}
                </Text>
              </Pressable>
            ) : null}
            <MobileImageViewerActions
              uri={taken.uri}
              buttonStyle={styles.picture}
              toastInset={inset + BUTTON}
            />
          </View>
        </div>
      ) : null}
      <TransientToast message={message} bottomInset={inset + BUTTON} />
    </>
  )
}

const OUTLINE_STYLE = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  overflow: 'visible',
  pointerEvents: 'none'
} as const
const BAR_STYLE = {
  position: 'absolute',
  left: 0,
  right: 0,
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none'
} as const

const stylesSheet = themedStyleSheet((colors) => ({
  bar: {
    flexDirection: 'row',
    padding: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    pointerEvents: 'auto'
  },
  copy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: BUTTON,
    paddingHorizontal: spacing.lg
  },
  copyText: { color: colors.textPrimary, fontSize: type.body.fontSize },
  picture: { width: BUTTON, height: BUTTON, alignItems: 'center', justifyContent: 'center' }
}))

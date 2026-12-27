import { ChevronRight, FileText } from 'lucide-react-native'
import { Pressable, StyleSheet, Text } from 'react-native'
import { matchMarkdownEmbedTag } from '../../../src/shared/markdown-embed-blocks/embed-tag'
import { MermaidFrame } from '../components/mermaid/MermaidDiagram'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

/** Why there is nothing to see of a tag, by what its author called it in Feishu. */
export function MobileEmbedNote({ tag, empty }: { tag: string; empty: boolean }) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const match = matchMarkdownEmbedTag(tag, 0)
  return (
    <MermaidFrame label={match?.attributes.get('alt') || match?.name}>
      <Text style={styles.note}>
        {empty
          ? t('markdownEmbedBlocks.nothingInIt', 'This block has nothing in it yet')
          : t(
              'markdownEmbedBlocks.stillInFeishu',
              'This block is still in Feishu. Import it on your computer to see it here.'
            )}
      </Text>
    </MermaidFrame>
  )
}

/** The file of a block that is not drawn here; a tap opens it in the file preview. */
export function MobileEmbedFileLink({
  path,
  onOpenFile
}: {
  path: string
  onOpenFile?: (path: string) => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  return (
    <Pressable
      style={({ pressed }) => [styles.file, pressed && pressedStyle]}
      disabled={!onOpenFile}
      onPress={() => onOpenFile?.(path)}
      accessibilityRole={onOpenFile ? 'link' : undefined}
    >
      <FileText size={18} color={colors.textSecondary} strokeWidth={1.75} />
      <Text style={styles.fileName} numberOfLines={1}>
        {path.split(/[\\/]/).at(-1)}
      </Text>
      {onOpenFile ? <ChevronRight size={16} color={colors.textMuted} strokeWidth={2} /> : null}
    </Pressable>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  note: { padding: spacing.md, color: colors.textSecondary, fontSize: type.body.fontSize },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    borderRadius: radii.surface,
    backgroundColor: colors.bgRaised
  },
  fileName: { flex: 1, color: colors.textPrimary, fontSize: type.body.fontSize }
}))

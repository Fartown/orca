import { MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN } from '../../../src/shared/self-hosted-artifacts/mobile-artifact-share'
import { ARTIFACT_SHARE_OPEN_HELP_PATH } from '../../../src/shared/self-hosted-artifacts/artifact-share-url'
import { useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { Check, Copy, ExternalLink, Share, Share2 } from 'lucide-react-native'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { ConfirmContent } from '../components/sheets/ConfirmModal'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { SheetSecondaryButton } from '../components/sheets/SheetSecondaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { MobileTerminalArtifactPreviewSource } from '../files/terminal-artifacts/mobile-terminal-artifact-grant-refresh'
import { useRouteShown } from '../navigation/route-shown'
import { useClipboardWriter } from '../platform/clipboard/clipboard'
import { openExternalLink } from '../platform/external-links/external-link'
import { radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useFileShare, type ShareSource } from './use-file-share'
import { useShareLink } from './use-share-link'

type Props = {
  hostId: string
  source: ShareSource
  unsaved?: boolean
  press?: (action: () => void) => () => void
  onSourceRefreshed?: (source: MobileTerminalArtifactPreviewSource) => void
}

export function canShareDocument(source: ShareSource): boolean {
  const path = 'relativePath' in source ? source.relativePath : source.absolutePath
  return MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN.test(path)
}

export function MobileArtifactShareButton(props: Props) {
  const t = useMobileTranslation()
  const [open, setOpen] = useState(false)
  const shown = useRouteShown()
  if (!canShareDocument(props.source)) {
    return null
  }
  const showPanel = () => setOpen(true)
  return (
    <>
      <NavBarButton
        icon={Share2}
        active={open}
        accessibilityLabel={t('lanShare.title', 'Share on local network')}
        onPress={props.press ? props.press(showPanel) : showPanel}
      />
      {shown ? (
        <BottomDrawer visible={open} onClose={() => setOpen(false)}>
          <SharePanel {...props} />
        </BottomDrawer>
      ) : null}
    </>
  )
}

function SharePanel({ hostId, source, unsaved, onSourceRefreshed }: Props) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const { result, host, error, connected, busy, request, retry } = useFileShare(
    hostId,
    source,
    onSourceRefreshed
  )
  const [confirmToken, setConfirmToken] = useState<string | null>(null)
  const token = result?.token
  if (token && token === confirmToken && result) {
    return (
      <ConfirmContent
        title={t('lanShare.confirm', 'Stop sharing {{folder}}?', { folder: result.workspaceLabel })}
        message={t('lanShare.revoke', 'All links to this folder will stop working.')}
        confirmLabel={t('lanShare.stop', 'Stop sharing')}
        destructive
        onConfirm={() => void request({ action: 'stop', token })}
        onCancel={() => setConfirmToken(null)}
      />
    )
  }
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('lanShare.title', 'Share on local network')}</Text>
        {host ? (
          <Text style={styles.detail}>{t('lanShare.host', 'Served by {{host}}', { host })}</Text>
        ) : null}
      </View>
      {error ? (
        <>
          <Text style={styles.error}>{error}</Text>
          {connected ? (
            <SheetSecondaryButton
              label={t('common.retry', 'Retry')}
              busy={busy === 'lookup'}
              onPress={() => void retry()}
            />
          ) : null}
        </>
      ) : result ? (
        <>
          <Text style={styles.detail}>
            {t(
              'lanShare.scope',
              'Anyone with the link can open all files in {{folder}} except .git, .env and similar files. The link shows the saved version.',
              { folder: result.workspaceLabel }
            )}
          </Text>
          {unsaved ? (
            <Text style={styles.detail}>
              {t('lanShare.unsaved', 'Save your changes to show them in the link.')}
            </Text>
          ) : null}
          {result.url ? (
            <LinkActions key={result.url} url={result.url} disabled={busy !== null} />
          ) : (
            <SheetPrimaryButton
              icon={Share2}
              label={t('lanShare.create', 'Generate link')}
              busy={busy === 'share'}
              onPress={() => void request({ action: 'share', rootPath: result.rootPath })}
            />
          )}
        </>
      ) : (
        <ActivityIndicator />
      )}
      {token ? (
        <SheetSecondaryButton
          label={t('lanShare.stop', 'Stop sharing')}
          busy={busy === 'stop'}
          disabled={busy !== null}
          onPress={() => setConfirmToken(token)}
        />
      ) : null}
    </View>
  )
}

function LinkActions({ url, disabled }: { url: string; disabled: boolean }) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const clipboard = useClipboardWriter()
  const { share, openPrivateLink } = useShareLink()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const copy = async () => {
    setError('')
    try {
      await clipboard.writeText(url)
      setCopied(true)
      return true
    } catch {
      setCopied(false)
      setError(t('components.sourceCopyButton.couldNotCopy', "Couldn't copy"))
      return false
    }
  }
  const open = async () => {
    setError('')
    if (!openPrivateLink && !(await copy())) {
      return
    }
    const opened = openPrivateLink
      ? await openPrivateLink(url).catch(() => false)
      : await openExternalLink(new URL(url).origin + ARTIFACT_SHARE_OPEN_HELP_PATH)
    if (!opened) {
      setError(t('lanShare.openFailed', 'Couldn’t open the link.'))
    }
  }
  return (
    <>
      <Text selectable style={styles.url}>
        {url}
      </Text>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <SheetPrimaryButton
        disabled={disabled}
        icon={copied ? Check : Copy}
        label={
          copied
            ? t('session.sheets.linkCopied', 'Link copied')
            : t('session.linkActionSheet.copyLink', 'Copy link')
        }
        onPress={() => void copy()}
      />
      <View style={styles.row}>
        <SheetSecondaryButton
          disabled={disabled}
          icon={ExternalLink}
          label={
            openPrivateLink
              ? t('browser.pagePrompt.openLink', 'Open link')
              : t('lanShare.copyAndOpen', 'Copy and open browser')
          }
          onPress={() => void open()}
        />
        {share ? (
          <SheetSecondaryButton
            disabled={disabled}
            icon={Share}
            label={t('lanShare.send', 'Share link')}
            onPress={() => {
              setError('')
              void share(url).catch(() =>
                setError(t('lanShare.sendFailed', 'Couldn’t share the link.'))
              )
            }}
          />
        ) : null}
      </View>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  panel: { gap: spacing.md },
  header: { gap: spacing.xs },
  title: { ...type.navTitle, color: colors.textPrimary },
  detail: { ...type.footnote, color: colors.textSecondary },
  url: {
    ...type.footnote,
    color: colors.textPrimary,
    backgroundColor: colors.sheetGroup,
    padding: spacing.md,
    borderRadius: radii.control
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly' },
  error: { ...type.footnote, color: colors.statusRed }
}))

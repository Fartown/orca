import { CircleAlert } from 'lucide-react-native'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { playableBrowserMediaMimeType } from '../../../../src/shared/file-preview/media-mime-types'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { MobileMediaPlayback } from '../../files/media/MobileMediaPlayback'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useWindowSafeAreaInsets } from '../../layout/side-safe-area'
import { useBackClaim } from '../../navigation/use-back-claim'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { MobilePageBar, wholeScreen } from './MobilePageBar'
import { pageFilesFrom } from './page-files'
import { mediaMimeType, type PageMedia } from './page-media'
import type { PageContact } from './use-page-contact'

/** A film or a sound of a page, played over the whole screen: the page's own frame may load neither. */
export function MobilePageMedia({
  media,
  contact,
  onOpenLink,
  onClose
}: {
  media: PageMedia
  contact: PageContact
  onOpenLink: (url: string) => void
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const insets = useWindowSafeAreaInsets()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [playable, setPlayable] = useState<{ uri: string; mimeType: string } | 'missing' | null>(
    null
  )
  const { url } = media
  const title =
    media.name ||
    (media.kind === 'video'
      ? t('markdownEmbedBlocks.playVideo', 'Play video')
      : t('markdownEmbedBlocks.playAudio', 'Play audio'))

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    dialog.focus()
    return () => dialog.close()
  }, [])
  useBackClaim(() => {
    onClose()
    return true
  })
  useEffect(() => {
    let uri: string | null = null
    const closed = new AbortController()
    const files = pageFilesFrom(contact, closed.signal)
    const bring = async (): Promise<void> => {
      const file =
        media.file ?? (await files.ask(media.url ?? '', { accept: `${media.kind}/*,*/*;q=0.1` }))
      if (closed.signal.aborted) {
        return
      }
      if ('status' in file && file.status >= 400) {
        throw new Error('page_file_unavailable')
      }
      const mimeType = playableBrowserMediaMimeType(mediaMimeType(media, file.type))
      uri = URL.createObjectURL(new Blob([new Uint8Array(file.body)], { type: mimeType }))
      setPlayable({ uri, mimeType })
    }
    bring().catch(() => closed.signal.aborted || setPlayable('missing'))
    return () => {
      closed.abort()
      if (uri) {
        URL.revokeObjectURL(uri)
      }
    }
  }, [contact, media])
  useEffect(() => {
    // The reader has asked for it. A phone that wants to be asked again shows its own button.
    const player = stageRef.current?.querySelector<HTMLMediaElement>('video, audio')
    player?.play().catch(() => undefined)
  }, [playable])

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-label={title}
      style={wholeScreen(insets, colors.bgBase)}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <MobilePageBar full title={title} label={t('common.close', 'Close')} onPress={onClose} />
      <div ref={stageRef} style={STAGE_STYLE}>
        {playable === null ? (
          <MobileStateView
            loading
            title={t('files.fileMediaPreview.loading', 'Loading media...')}
          />
        ) : playable === 'missing' ? (
          <MobileStateView
            icon={CircleAlert}
            title={t(
              'markdownEmbedBlocks.fileMissing',
              'Couldn’t get this file. It may be too large.'
            )}
            action={
              url
                ? {
                    label: t('markdown.remoteImage.openInBrowser', 'Open in browser'),
                    onPress: () => onOpenLink(url)
                  }
                : null
            }
          />
        ) : (
          <MobileMediaPlayback uri={playable.uri} mimeType={playable.mimeType} title={media.name} />
        )}
      </div>
    </dialog>
  )
}

const STAGE_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: '1 1 0',
  minHeight: 0
}

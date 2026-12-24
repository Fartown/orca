import { Undo2 } from 'lucide-react-native'
import {
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties
} from 'react'
import { createPortal } from 'react-dom'
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native'
import { BoundedMap } from '../../../../src/shared/collections/bounded-map'
import { parseHtmlBoxPage } from '../../../../src/shared/markdown-embed-blocks/html-box-page'
import { TransientToast, useTransientToast } from '../../components/feedback/TransientToast'
import { MarkdownLinkHandlerContext } from '../../components/markdown/links/markdown-link-handler'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useWindowSafeAreaInsets } from '../../layout/side-safe-area'
import { useBackClaim } from '../../navigation/use-back-claim'
import { useImageActions } from '../../platform/image-actions/image-actions'
import { pressedStyle, radii, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors, useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { MobileEmbedDocumentContext } from '../mobile-embed-files'
import { joinLivePages } from './live-pages'
import { MobilePageBar, PAGE_BAR_HEIGHT, PAGE_DIALOG_STYLE, wholeScreen } from './MobilePageBar'
import { MobilePageMedia } from './MobilePageMedia'
import { answerToRun, pageToRun, type PageToRun } from './page-answer'
import { PageRequestNotSentError, pageFilesFrom, type PageRequest } from './page-files'
import { pageLackText } from './page-lack-text'
import type { PageMedia } from './page-media'
import { distanceFromScreen, revealInFrame, scrollerAround } from './page-place'
import {
  startPhonePage,
  type MadeFile,
  type PhonePageEvent,
  type PhonePageRun
} from './phone-page-run'
import { usePageContact } from './use-page-contact'

const FIRST_HEIGHT = 240
/** How far past the screen a page runs, in screens: what is scrolled to is there already. */
const REACH = '75% 0px'
/** A page last seen at this height gets it back at once, and the document does not move. */
const heights = new BoundedMap<string, number>({
  maxEntries: 200,
  maxBytes: 8 * 1024 * 1024,
  sizeOf: (_, source) => source.length * 2
})

/** A web page running in the document, or over the whole screen without starting anew. */
export function MobileHtmlBoxStage({ source }: { source: string }) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const scheme = useMobileColorScheme()
  const insets = useWindowSafeAreaInsets()
  const t = useMobileTranslation()
  const openLink = useContext(MarkdownLinkHandlerContext)
  const embedDocument = useContext(MobileEmbedDocumentContext)
  const contact = usePageContact(embedDocument?.connected ? embedDocument.client : null)
  const [files] = useState(() => pageFilesFrom(contact))
  const actionsFor = useImageActions()
  const { message, showToast } = useTransientToast()
  const written = useMemo(() => pageToRun(parseHtmlBoxPage(source)), [source])
  /** What a site answered a form of the page with, shown in its place. */
  const [answer, setAnswer] = useState<PageToRun | null>(null)
  const toRun = answer ?? written
  const title = toRun.traits.title ?? t('markdownEmbedBlocks.webPage', 'Web page')

  const blockRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const holderRef = useRef<HTMLDivElement>(null)
  const runRef = useRef<PhonePageRun | null>(null)
  const wantedRef = useRef(false)
  const touchedRef = useRef(false)
  const closedRef = useRef<AbortController | null>(null)
  /** Counts what was to take the page's place: only the answer to the last form sent still does. */
  const turnRef = useRef(0)
  const [height, setHeight] = useState(() => heights.peek(source) ?? FIRST_HEIGHT)
  const [near, setNear] = useState(false)
  const [full, setFull] = useState(false)
  const [state, setState] = useState<'stopped' | 'starting' | 'shown' | 'failed'>('stopped')
  const [times, setTimes] = useState(0)
  const [posting, setPosting] = useState(0)
  const [playing, setPlaying] = useState<PageMedia | null>(null)
  const wanted = near || full
  if (wanted && state === 'stopped') {
    setState('starting')
    setTimes((count) => count + 1)
  }

  const share = async ({ type: fileType, body }: MadeFile): Promise<void> => {
    const uri = `data:${fileType};base64,${encodeBase64Bytes(new Uint8Array(body))}`
    const act = fileType.startsWith('image/') ? actionsFor?.(uri) : null
    if (act) {
      await act('share')
    } else {
      showToast(pageLackText(t, 'other', ''))
    }
  }
  const showInstead = (next: PageToRun | null): void => {
    turnRef.current += 1
    setAnswer(next)
    setHeight((!next && heights.peek(source)) || FIRST_HEIGHT)
    setState('stopped')
  }
  const post = async (request: PageRequest, closed: AbortSignal): Promise<void> => {
    const turn = ++turnRef.current
    setPosting((count) => count + 1)
    try {
      const next = answerToRun(await files.send(request, closed))
      if (next && turn === turnRef.current) {
        showInstead(next)
      } else {
        showToast(t('markdownEmbedBlocks.sent', 'Sent'))
      }
    } catch (error) {
      showToast(
        error instanceof PageRequestNotSentError
          ? t('tasks.commentSend.failed', 'Not sent. Try sending it again.')
          : pageLackText(t, 'silence', '')
      )
    } finally {
      setPosting((count) => count - 1)
    }
  }
  const hear = useEffectEvent((event: PhonePageEvent): void => {
    switch (event.kind) {
      case 'height':
        if (!answer) {
          heights.set(source, event.height)
        }
        setHeight(event.height)
        break
      case 'shown':
        setState('shown')
        break
      case 'link':
        openLink(event.url)
        break
      case 'lack':
        showToast(pageLackText(t, event.lack, event.text))
        break
      case 'file':
        share(event.file).catch(() =>
          showToast(t('chat.nativeChatImageViewer.shareFailed', "Couldn't share image"))
        )
        break
      case 'post':
        void post(event.request, closedRef.current!.signal)
        break
      case 'play':
        setPlaying(event.media)
        break
      case 'fill':
        setFull(event.on)
        break
      case 'touched':
        touchedRef.current = true
        break
      case 'finger':
        // The scroller tells the reader's scrolling from its own by the touches it sees.
        blockRef.current?.dispatchEvent(new Event('touchmove', { bubbles: true }))
        break
      case 'reveal':
        revealInFrame(holderRef.current!, event)
        break
      case 'ended':
        if (event.why === 'left') {
          showToast(
            t(
              'markdownEmbedBlocks.startedOver',
              'The page left for another address and was reopened'
            )
          )
        }
        setState(event.why === 'left' ? 'stopped' : 'failed')
        break
    }
  })
  const start = useEffectEvent((signal: AbortSignal) =>
    startPhonePage({
      holder: holderRef.current!,
      run: toRun,
      title,
      files,
      scheme,
      words: {
        film: t('markdownEmbedBlocks.playVideo', 'Play video'),
        sound: t('markdownEmbedBlocks.playAudio', 'Play audio'),
        frame: t('markdownEmbedBlocks.noFrame', 'Other sites can’t be shown here on the phone'),
        open: t('markdownEmbedBlocks.openInBrowser', 'Open in browser')
      },
      onEvent: (event) => {
        if (!signal.aborted) {
          hear(event)
        }
      },
      signal
    })
  )
  const settle = useEffectEvent((run: PhonePageRun): void => {
    runRef.current = run
    run.wear(scheme)
    run.rest(!wanted)
    run.fill(full)
  })

  useEffect(() => {
    const block = blockRef.current!
    const reach = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting === true),
      { root: scrollerAround(block), rootMargin: REACH }
    )
    reach.observe(block)
    return () => reach.disconnect()
  }, [])
  useEffect(() => {
    const closed = new AbortController()
    closedRef.current = closed
    return () => closed.abort()
  }, [])
  useEffect(() => {
    if (times === 0) {
      return
    }
    const ended = new AbortController()
    touchedRef.current = false
    const leave = joinLivePages({
      distance: () => (wantedRef.current ? null : distanceFromScreen(blockRef.current)),
      isTouched: () => touchedRef.current,
      stop: () => {
        ended.abort()
        runRef.current?.close()
        runRef.current = null
        setState('stopped')
      }
    })
    start(ended.signal).then(
      (run) => run && settle(run),
      () => ended.signal.aborted || setState('failed')
    )
    return () => {
      ended.abort()
      leave()
      runRef.current?.close()
      runRef.current = null
    }
  }, [source, times])
  useEffect(() => {
    wantedRef.current = wanted
    runRef.current?.rest(!wanted)
  }, [wanted])
  useEffect(() => runRef.current?.wear(scheme), [scheme])
  useEffect(() => runRef.current?.fill(full), [full])

  useLayoutEffect(() => {
    // The same element in the document and over all of it: a frame that is moved loads anew.
    const dialog = dialogRef.current!
    if (full) {
      dialog.showModal()
      dialog.focus()
      return () => dialog.close()
    }
  }, [full])
  useBackClaim(
    full
      ? () => {
          setFull(false)
          return true
        }
      : null
  )

  const isScreen = toRun.traits.heightMode === 'viewport'
  const toast = (
    <TransientToast message={message} bottomInset={insets.bottom + (full ? 0 : TOAST_CLEARANCE)} />
  )
  return (
    <div ref={blockRef} data-testid="html-box" style={BLOCK_STYLE}>
      {/* Holds the place while the page is over the whole screen. */}
      <div
        style={{
          paddingTop: PAGE_BAR_HEIGHT,
          ...(isScreen ? { aspectRatio: '16 / 9' } : { height })
        }}
      />
      <dialog
        ref={dialogRef}
        tabIndex={-1}
        role={full ? undefined : 'group'}
        aria-label={title}
        style={
          full
            ? wholeScreen(insets, colors.bgBase)
            : { ...INLINE_STYLE, boxShadow: `0 0 0 1px ${colors.borderSubtle}` }
        }
        onCancel={(event) => {
          event.preventDefault()
          setFull(false)
        }}
      >
        <MobilePageBar
          title={title}
          full={full}
          label={
            full
              ? t('common.close', 'Close')
              : t('chat.nativeChatVisual.openFullscreen', 'Open {{title}} full screen', { title })
          }
          onPress={() => setFull(!full)}
        >
          {posting > 0 ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
          {answer ? (
            <Pressable
              style={({ pressed }) => [styles.back, pressed && pressedStyle]}
              onPress={() => showInstead(null)}
              accessibilityRole="button"
            >
              <Undo2 size={13} color={colors.textSecondary} strokeWidth={2} />
              <Text style={styles.backText}>
                {t('markdownEmbedBlocks.backToPage', 'Back to the page')}
              </Text>
            </Pressable>
          ) : null}
        </MobilePageBar>
        <div style={BODY_STYLE}>
          <div ref={holderRef} style={HOLDER_STYLE} />
          {state === 'shown' ? null : (
            <Pressable
              style={styles.cover}
              disabled={state !== 'failed'}
              onPress={() => setState('stopped')}
            >
              {state === 'failed' ? (
                <Text style={styles.coverText}>
                  {t('markdownEmbedBlocks.notStarted', 'The page didn’t start. Tap to try again.')}
                </Text>
              ) : (
                <ActivityIndicator size="small" color={colors.textMuted} />
              )}
            </Pressable>
          )}
        </div>
        {full ? toast : null}
      </dialog>
      {playing ? (
        <MobilePageMedia
          media={playing}
          files={files}
          onOpenLink={openLink}
          onClose={() => setPlaying(null)}
        />
      ) : null}
      {/* A page can be taller than the screen, and its bottom out of sight. */}
      {full ? null : createPortal(toast, document.body)}
    </div>
  )
}

const BLOCK_STYLE: CSSProperties = { position: 'relative', marginBottom: spacing.sm }
const INLINE_STYLE: CSSProperties = {
  ...PAGE_DIALOG_STYLE,
  position: 'absolute',
  padding: 0,
  borderRadius: radii.surface,
  background: 'transparent'
}
const BODY_STYLE: CSSProperties = { position: 'relative', flex: '1 1 0', minHeight: 0 }
const HOLDER_STYLE: CSSProperties = { position: 'absolute', inset: 0 }
/** Keeps a message off what is at the bottom of a screen, such as where a chat is written. */
const TOAST_CLEARANCE = 72

const stylesSheet = themedStyleSheet((colors) => ({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: '100%',
    paddingHorizontal: spacing.sm
  },
  backText: { color: colors.textSecondary, fontSize: type.meta.fontSize },
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgRaised
  },
  coverText: {
    padding: spacing.md,
    color: colors.textSecondary,
    fontSize: type.body.fontSize,
    textAlign: 'center'
  }
}))

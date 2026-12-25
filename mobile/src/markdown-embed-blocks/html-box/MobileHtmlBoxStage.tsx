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
import { ActivityIndicator, Pressable, Text } from 'react-native'
import { BoundedMap } from '../../../../src/shared/collections/bounded-map'
import { parseHtmlBoxPage } from '../../../../src/shared/markdown-embed-blocks/html-box-page'
import { moveWholeAround } from '../../../../src/shared/markdown-embed-blocks/whole-moves'
import { TransientToast, useTransientToast } from '../../components/feedback/TransientToast'
import { MarkdownLinkHandlerContext } from '../../components/markdown/links/markdown-link-handler'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useWindowSafeAreaInsets } from '../../layout/side-safe-area'
import { useRouteShown } from '../../navigation/route-shown'
import { useBackClaim } from '../../navigation/use-back-claim'
import { useImageActions } from '../../platform/image-actions/image-actions'
import { pressedStyle, radii, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors, useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { MobileEmbedDocumentContext } from '../mobile-embed-document'
import { joinLivePages, stopFarPages } from './live-pages'
import { MobilePageBar, PAGE_DIALOG_STYLE, wholeScreen } from './MobilePageBar'
import { MobilePageCover } from './MobilePageCover'
import { MobilePageMedia } from './MobilePageMedia'
import { answerToRun, pageToRun, type PageToRun } from './page-answer'
import { PageRequestNotSentError, pageFilesFrom, type PageRequest } from './page-files'
import { pageLackText } from './page-lack-text'
import type { PageMedia } from './page-media'
import { distanceFromScreen, revealInFrame, roomForPage, scrollerAround } from './page-place'
import {
  startPhonePage,
  type MadeFile,
  type PhonePageEvent,
  type PhonePageRun
} from './phone-page-run'
import { useNearScreen } from './use-near-screen'
import { usePageContact } from './use-page-contact'
import { useToastWhenSeen } from './use-toast-when-seen'

/** A page last seen at this height gets it back at once, and the document does not move. */
const heights = new BoundedMap<string, number>({
  maxEntries: 200,
  maxBytes: 8 * 1024 * 1024,
  sizeOf: (_, source) => source.length * 2
})

/** A page from when it is started until it ends; `run` is null before there is anything of it. */
type Running = {
  page: PageToRun
  ended: AbortController
  run: PhonePageRun | null
  leave: () => void
}

/** What is no longer heard of a page once the one that is to take its place is on its way. */
const OF_ITS_PLACE = new Set<PhonePageEvent['kind']>(['height', 'shown', 'ended'])

/** What goes over what the reader sees, and is not for a page that is put away. */
const OVER_THE_SCREEN = new Set<PhonePageEvent['kind']>(['link', 'file', 'play', 'fill', 'reveal'])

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
  const actionsFor = useImageActions()
  const { message, showToast } = useTransientToast()
  const showWhenSeen = useToastWhenSeen(showToast)
  const written = useMemo(() => pageToRun(parseHtmlBoxPage(source)), [source])
  /** What a site answered a form of the page with, shown in its place. */
  const [answer, setAnswer] = useState<PageToRun | null>(null)
  const toRun = answer ?? written
  const [shownPage, setShownPage] = useState(toRun)

  const blockRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const holderRef = useRef<HTMLDivElement>(null)
  /** The page, and before it the one it takes the place of, until all of it is there. */
  const runsRef = useRef<Running[]>([])
  const wantedRef = useRef(false)
  const touchedRef = useRef(false)
  const closedRef = useRef<AbortController | null>(null)
  /** Counts what was to take the page's place: only the answer to the last form sent still does. */
  const turnRef = useRef(0)
  const [height, setHeight] = useState<number | null>(() => heights.peek(source) ?? null)
  const near = useNearScreen(blockRef)
  const isSeen = useRouteShown()
  const [full, setFull] = useState(false)
  const [state, setState] = useState<'stopped' | 'starting' | 'shown' | 'failed' | 'left'>(
    'stopped'
  )
  const [times, setTimes] = useState(0)
  const [posting, setPosting] = useState(0)
  const [playing, setPlaying] = useState<PageMedia | null>(null)
  const [started, setStarted] = useState(source)
  const wanted = near || full
  if (!isSeen && (full || playing)) {
    setFull(false)
    setPlaying(null)
  }
  if (started !== source) {
    setStarted(source)
    setAnswer(null)
    if (wanted && state === 'shown') {
      setTimes((count) => count + 1)
    } else {
      setState('stopped')
    }
  }
  if (wanted && state === 'stopped') {
    setState('starting')
    setTimes((count) => count + 1)
  }
  // The page before stays in sight until the next one is there, and so does what it is called.
  const { traits } = state === 'shown' ? shownPage : toRun
  const title = traits.title ?? t('markdownEmbedBlocks.webPage', 'Web page')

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
    setHeight(next ? null : (heights.peek(source) ?? null))
    setState('stopped')
  }
  const post = async (
    request: PageRequest,
    isReplaced: boolean,
    closed: AbortSignal
  ): Promise<void> => {
    // What a page is sent as an answer is not to take the place of the one after it.
    const turn = isReplaced ? null : ++turnRef.current
    setPosting((count) => count + 1)
    try {
      const next = answerToRun(await pageFilesFrom(contact, closed).send(request))
      if (next && turn === turnRef.current) {
        showInstead(next)
      } else {
        showWhenSeen(t('markdownEmbedBlocks.sent', 'Sent'))
      }
    } catch (error) {
      showWhenSeen(
        error instanceof PageRequestNotSentError
          ? t('tasks.commentSend.failed', 'Not sent. Try sending it again.')
          : pageLackText(t, 'silence', '')
      )
    } finally {
      setPosting((count) => count - 1)
    }
  }
  const end = (next: 'stopped' | 'left' | 'failed'): void => {
    runsRef.current.splice(0).forEach(({ ended }) => ended.abort())
    setState(next)
  }
  const hear = useEffectEvent((event: PhonePageEvent, from: Running): void => {
    const isReplaced = runsRef.current.at(-1) !== from
    if (
      from.ended.signal.aborted ||
      (isReplaced && OF_ITS_PLACE.has(event.kind)) ||
      (!isSeen && OVER_THE_SCREEN.has(event.kind))
    ) {
      return
    }
    switch (event.kind) {
      case 'height':
        if (!answer) {
          heights.set(source, event.height)
        }
        setHeight(event.height)
        break
      case 'shown':
        for (const { ended } of runsRef.current.splice(0, runsRef.current.length - 1)) {
          ended.abort()
          touchedRef.current = false
        }
        setShownPage(from.page)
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
        void post(event.request, isReplaced, closedRef.current!.signal)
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
        // One that left waits for the reader: a page that leaves as it opens would open forever.
        if (event.why === 'left') {
          end('left')
        } else {
          setState('failed')
        }
        break
    }
  })
  const start = useEffectEvent((): void => {
    // Of the pages before it only the one the reader sees stays, until this one takes its place.
    const isReplacement = state === 'shown'
    touchedRef.current &&= isReplacement
    runsRef.current.splice(isReplacement ? 1 : 0).forEach(({ ended }) => ended.abort())
    runsRef.current.forEach(({ leave }) => leave())
    const leave = joinLivePages({
      distance: () => (wantedRef.current ? null : distanceFromScreen(blockRef.current)),
      isTouched: () => touchedRef.current,
      stop: () => end('stopped')
    })
    const running: Running = { page: toRun, ended: new AbortController(), run: null, leave }
    const { signal } = running.ended
    signal.addEventListener('abort', leave)
    runsRef.current.push(running)
    startPhonePage({
      holder: holderRef.current!,
      isReplacement,
      run: toRun,
      title: toRun.traits.title ?? t('markdownEmbedBlocks.webPage', 'Web page'),
      contact,
      scheme,
      words: {
        film: t('markdownEmbedBlocks.playVideo', 'Play video'),
        sound: t('markdownEmbedBlocks.playAudio', 'Play audio'),
        frame: t('markdownEmbedBlocks.noFrame', 'Other sites can’t be shown here on the phone'),
        open: t('markdown.remoteImage.openInBrowser', 'Open in browser')
      },
      onEvent: (event) => hear(event, running),
      signal
    }).then(
      (run) => {
        running.run = run
        settle(run)
      },
      () => signal.aborted || end('failed')
    )
  })
  const settle = useEffectEvent((run: PhonePageRun | null): void => {
    run?.wear(scheme)
    run?.rest(!wanted)
    run?.fill(full)
  })

  useEffect(() => {
    const closed = new AbortController()
    closedRef.current = closed
    const { current: runs } = runsRef
    return () => {
      closed.abort()
      runs.splice(0).forEach(({ ended }) => ended.abort())
    }
  }, [])
  // What the page before was sent as an answer is not to take the place of this one.
  useEffect(() => void (turnRef.current += 1), [source])
  useEffect(() => {
    if (times > 0) {
      start()
    }
  }, [times])
  useEffect(() => {
    wantedRef.current = wanted
    runsRef.current.forEach(({ run }) => run?.rest(!wanted))
    if (!wanted) {
      stopFarPages()
    }
  }, [wanted])
  useEffect(() => runsRef.current.forEach(({ run }) => run?.wear(scheme)), [scheme])
  useEffect(() => runsRef.current.forEach(({ run }) => run?.fill(full)), [full])

  useLayoutEffect(() => {
    const block = blockRef.current!
    const scroller = scrollerAround(block)
    if (scroller) {
      moveWholeAround(block, scroller)
    }
  }, [])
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

  const isScreen = traits.heightMode === 'viewport'
  const toast = (
    <TransientToast message={message} bottomInset={insets.bottom + (full ? 0 : TOAST_CLEARANCE)} />
  )
  return (
    <div ref={blockRef} data-testid="html-box" style={BLOCK_STYLE}>
      {/* Holds the place while the page is over the whole screen. */}
      <div style={roomForPage(isScreen ? null : height)} />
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
            <MobilePageCover state={state} onPress={() => setState('stopped')} />
          )}
        </div>
        {full ? toast : null}
      </dialog>
      {playing ? (
        <MobilePageMedia
          media={playing}
          contact={contact}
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
  background: 'transparent',
  // Cuts the corners off without holding on to what is to stay in sight.
  overflow: 'clip'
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
  backText: { color: colors.textSecondary, fontSize: type.meta.fontSize }
}))

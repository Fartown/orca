import { useEffect, useEffectEvent } from 'react'
import { hasCustomTitleBar, hasMacTrafficLights } from '@/app-shell/chrome/app-window-chrome'
import {
  listenForViewerZoomRequests,
  type ViewerZoomDirection
} from '@/components/editor/viewer-viewport/viewer-zoom-request'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { keybindingMatchesAction } from '../../../shared/keybindings/matching'
import { holdFillingSurface } from './filling-surfaces'

/** The top corners the window's own buttons are in, over a block that fills the window. */
export function useWindowButtons(): { start: boolean; end: boolean } {
  const windowFullScreen = useAppStoreKey('isFullScreen')
  return { start: hasMacTrafficLights && !windowFullScreen, end: hasCustomTitleBar }
}

/** Looks to the app like the backdrop of a pane's dialog: tab shortcuts stay off behind it. */
function coverWindow(): () => void {
  const container = document.createElement('div')
  container.dataset.activityPortalContainer = ''
  const backdrop = document.createElement('div')
  backdrop.dataset.slot = 'dialog-overlay'
  container.append(backdrop)
  document.body.append(container)
  return () => container.remove()
}

const changesText = ({ key, target }: KeyboardEvent): boolean =>
  /^[avxyz]$/i.test(key) && !(target instanceof HTMLInputElement)

/** An editor around a block would select it at a click, and paste over it or cut it. */
function keepFromEditor(surface: HTMLElement): () => void {
  const onMouseDown = (event: MouseEvent): void => {
    if (event.target instanceof HTMLInputElement) {
      return
    }
    event.preventDefault()
    if (surface.matches(':popover-open')) {
      surface.focus({ preventScroll: true })
    }
  }
  const stop = (event: Event): void => event.stopPropagation()
  const clipboard = ['copy', 'cut', 'paste']
  surface.addEventListener('mousedown', onMouseDown)
  clipboard.forEach((kind) => surface.addEventListener(kind, stop))
  return () => {
    surface.removeEventListener('mousedown', onMouseDown)
    clipboard.forEach((kind) => surface.removeEventListener(kind, stop))
  }
}

/**
 * Lets a block that fills the window stand in it as a dialog does: keys stay with it, and it goes
 * with its pane. `zoom` takes the app's zoom keys.
 */
export function useFillingWindow(
  surface: HTMLElement | null,
  filling: boolean,
  { close, zoom }: { close: () => void; zoom?: (direction: ViewerZoomDirection) => void }
): void {
  const onClose = useEffectEvent(close)
  const onZoom = useEffectEvent((direction: ViewerZoomDirection) => zoom?.(direction))
  const zooms = zoom !== undefined
  useEffect(() => (surface ? keepFromEditor(surface) : undefined), [surface])
  useEffect(() => {
    if (!filling || !surface) {
      return
    }
    // Typing goes where the selection is, even when that is not where the focus is.
    window.getSelection()?.removeAllRanges()
    const uncover = coverWindow()
    const letGo = holdFillingSurface(surface)
    const stopZoom = zooms
      ? listenForViewerZoomRequests(onZoom, { current: surface }, 'popup')
      : null
    const onKeyDown = (event: KeyboardEvent): void => {
      const { keybindings } = useAppStore.getState()
      if (
        keybindingMatchesAction('tab.close', event, getShortcutPlatform(), keybindings, {
          context: 'app'
        })
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
      } else if (!event.metaKey && !event.ctrlKey) {
        // The chat behind sends what is typed anywhere in it to its composer.
        event.stopImmediatePropagation()
      } else if (changesText(event)) {
        // The browser would do it to the last text that was edited, wherever that is.
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    addAppKeyListener('keydown', onKeyDown, { first: true })
    // Its pane can be switched away, e.g. by a notification; it must not wait there to come back.
    const closeIfHidden = (): void => {
      if (!surface.checkVisibility()) {
        onClose()
      }
    }
    const shown = new IntersectionObserver(closeIfHidden)
    shown.observe(surface)
    return () => {
      uncover()
      letGo()
      stopZoom?.()
      removeAppKeyListener('keydown', onKeyDown)
      shown.disconnect()
      closeIfHidden()
    }
  }, [filling, surface, zooms])
}

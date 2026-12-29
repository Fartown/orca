import { useSyncExternalStore } from 'react'
import { isPrinting, watchPrinting } from '@/markdown-embed-blocks/use-printing'
import { ARTIFACT_SHARE_THEME_KEY } from '../../../../../../shared/self-hosted-artifacts/artifact-share-documents-contract'

const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function stored(): boolean | null {
  try {
    const value = localStorage.getItem(ARTIFACT_SHARE_THEME_KEY)
    return value === 'dark' ? true : value === 'light' ? false : null
  } catch {
    return null
  }
}

/** What the reader chose; null follows the system. */
let chosen = stored()

// The frame always receives the reader's preference, even when its page needs a different surround.
export const isShareThemeDark = (): boolean => !isPrinting() && (chosen ?? system.matches)
let htmlSurround: boolean | null = null

export function setHtmlSurround(dark: boolean | null): void {
  if (htmlSurround !== dark) {
    htmlSurround = dark
    applyShareTheme()
  }
}

export function applyShareTheme(): void {
  const isDark = !isPrinting() && (htmlSurround ?? isShareThemeDark())
  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
  // The bar of a phone's browser is part of the page to look at.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', getComputedStyle(document.documentElement).backgroundColor)
  for (const listener of listeners) {
    listener()
  }
}

/** Back at what the system says, it follows the system again. */
export function toggleShareTheme(): void {
  const next = !isShareThemeDark()
  chosen = next === system.matches ? null : next
  try {
    if (chosen === null) {
      localStorage.removeItem(ARTIFACT_SHARE_THEME_KEY)
    } else {
      localStorage.setItem(ARTIFACT_SHARE_THEME_KEY, chosen ? 'dark' : 'light')
    }
  } catch {
    // Kept until the page is closed.
  }
  applyShareTheme()
  // The buttons would change half a beat after the page.
  for (const animation of document.getAnimations()) {
    if (animation instanceof CSSTransition) {
      animation.finish()
    }
  }
}

export function installShareTheme(): void {
  applyShareTheme()
  system.addEventListener('change', applyShareTheme)
  watchPrinting(applyShareTheme)
}

export function useShareThemeIsDark(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, isShareThemeDark)
}

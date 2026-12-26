import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { ARTIFACT_SHARE_THEME_KEY } from '../../../../../../shared/self-hosted-artifacts/artifact-share-documents-contract'
import { toastWhile } from '../share-toast'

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
let isPrinting = false

export const isShareThemeDark = (): boolean => !isPrinting && (chosen ?? system.matches)

export function applyShareTheme(): void {
  const isDark = isShareThemeDark()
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
  const print = (next: boolean) => (): void => {
    isPrinting = next
    applyShareTheme()
  }
  window.addEventListener('beforeprint', print(true))
  window.addEventListener('afterprint', print(false))
}

export function useShareThemeIsDark(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, isShareThemeDark)
}

const DRAWINGS_MS = 600

/** On paper it is light, and the drawings need a moment to be so too. */
export async function printSharePage(preparing: string): Promise<void> {
  if (isShareThemeDark()) {
    isPrinting = true
    flushSync(applyShareTheme)
    await toastWhile(preparing, new Promise((resolve) => setTimeout(resolve, DRAWINGS_MS)))
  }
  window.print()
}

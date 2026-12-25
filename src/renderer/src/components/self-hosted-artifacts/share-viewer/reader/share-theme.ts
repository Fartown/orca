import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'orca.shareViewer.theme'
const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function stored(): boolean | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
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
  for (const listener of listeners) {
    listener()
  }
}

export function toggleShareTheme(): void {
  chosen = !isShareThemeDark()
  try {
    localStorage.setItem(STORAGE_KEY, chosen ? 'dark' : 'light')
  } catch {
    // Kept until the page is closed.
  }
  applyShareTheme()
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
export function printSharePage(): void {
  const wasDark = isShareThemeDark()
  isPrinting = true
  applyShareTheme()
  setTimeout(() => window.print(), wasDark ? DRAWINGS_MS : 0)
}

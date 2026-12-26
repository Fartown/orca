import { useCallback, useState } from 'react'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'

/** ⌘G or Ctrl+G goes to the next match, with Shift to the one before. */
export function stepsWithKey(event: KeyboardEvent, step: (direction: 1 | -1) => void): boolean {
  const isCommand = getShortcutPlatform() === 'darwin' ? event.metaKey : event.ctrlKey
  if (!isCommand || event.altKey || event.code !== 'KeyG') {
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  step(event.shiftKey ? -1 : 1)
  return true
}

/** What is in the find bar: kept when that is closed, and looked for once it is asked for again. */
export function useFindText({
  query,
  setQuery,
  moveToMatch
}: {
  /** What is looked for now. */
  query: string
  setQuery: (query: string) => void
  moveToMatch: (direction: 1 | -1) => void
}) {
  const [searchText, setSearchText] = useState('')
  const stepSearch = useCallback(
    (direction: 1 | -1): void => {
      if (query === searchText) {
        moveToMatch(direction)
      } else {
        setQuery(searchText)
      }
    },
    [moveToMatch, query, searchText, setQuery]
  )
  return { searchText, setSearchText, stepSearch }
}

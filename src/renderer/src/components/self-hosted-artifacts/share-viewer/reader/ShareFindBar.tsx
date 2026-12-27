import type { RefObject } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import { useTranslate } from '@/i18n/use-translate'
import { ESCAPE_KEY, shareShortcut } from './share-shortcut'
import type { ShareFind } from './use-share-find'

const isTouch = window.matchMedia('(pointer: coarse)')

/** Finds in the text. It takes the place of the buttons of the bar that it is in. */
export function ShareFindBar({
  find,
  inputRef
}: {
  find: ShareFind
  inputRef: RefObject<HTMLInputElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const { found, query } = find
  const label = t('markdownReader.page.find', 'Find in the document')
  const isIdle = found ? found.count === 0 : query.trim() === ''
  return (
    <form role="search" className="share-find" onSubmit={(event) => event.preventDefault()}>
      <label>
        <Search aria-hidden />
        <ImeInput
          ref={inputRef}
          autoFocus
          aria-label={label}
          placeholder={label}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          defaultValue={query}
          onFocus={({ target }) => target.select()}
          onChange={({ target, nativeEvent }) => {
            // On a computer the letters before a Chinese word is chosen are not looked for; a phone composes all words.
            if (
              !(nativeEvent instanceof InputEvent && nativeEvent.isComposing) ||
              isTouch.matches
            ) {
              find.search(target.value)
            }
          }}
          onCompositionEnd={({ currentTarget }) => find.search(currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') {
              return
            }
            if (isTouch.matches) {
              // Without the keyboard what was found can be seen.
              event.currentTarget.blur()
            }
            if (!found) {
              find.step(1)
            } else if (!isTouch.matches) {
              find.step(event.shiftKey ? -1 : 1)
            }
          }}
        />
        <span role="status">
          {found
            ? found.count === 0
              ? t('markdownReader.page.nothingFound', 'No results')
              : `${found.at}/${found.count}`
            : null}
        </span>
      </label>
      <i aria-hidden />
      <button
        type="button"
        className="share-icon-button"
        disabled={isIdle}
        aria-label={t('markdownReader.page.previousMatch', 'Previous match')}
        title={`${t('markdownReader.page.previousMatch', 'Previous match')} (${shareShortcut('G', true)})`}
        onClick={() => find.step(-1)}
      >
        <ChevronUp aria-hidden />
      </button>
      <button
        type="button"
        className="share-icon-button"
        disabled={isIdle}
        aria-label={t('markdownReader.page.nextMatch', 'Next match')}
        title={`${t('markdownReader.page.nextMatch', 'Next match')} (${shareShortcut('G')})`}
        onClick={() => find.step(1)}
      >
        <ChevronDown aria-hidden />
      </button>
      <button
        type="button"
        className="share-icon-button"
        aria-label={t('markdownReader.page.closeFind', 'Close find')}
        title={`${t('markdownReader.page.closeFind', 'Close find')} (${ESCAPE_KEY})`}
        onClick={find.close}
      >
        <X aria-hidden />
      </button>
    </form>
  )
}

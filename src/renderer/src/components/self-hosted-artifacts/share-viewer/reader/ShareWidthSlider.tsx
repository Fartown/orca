import { useTranslate } from '@/i18n/use-translate'
import type { ShareWidth } from './use-share-panels'

/** Any width between the narrow and the wide one. The browser's own slider, for the size of the page. */
export function ShareWidthSlider({ width }: { width: ShareWidth }): React.JSX.Element {
  const t = useTranslate()
  const { least, most, now } = width.range
  const label = t('markdownReader.width.any', 'Any width')
  const style: Record<`--${string}`, string> = {
    '--share-filled': `${((now - least) / (most - least)) * 100}%`
  }
  return (
    <label className="share-menu-setting share-width-slider">
      {label}
      <input
        type="range"
        min={least}
        max={most}
        value={now}
        aria-label={label}
        aria-valuetext={`${now}%`}
        style={style}
        // Safari takes the focus away on a press, and the arrow keys go on from here.
        onPointerUp={({ currentTarget }) => currentTarget.focus()}
        onChange={({ target }) => width.drag(target.valueAsNumber)}
      />
      <output>{now}%</output>
    </label>
  )
}

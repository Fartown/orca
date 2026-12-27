import { useEffect, useState } from 'react'
import { exceedsMarkdownRichModeSizeLimit } from '@/components/editor/markdown/render-mode/markdown-rich-size-limit'
import { hasShareMath, loadShareMath } from '../viewer-katex-shim'

const nextPaint = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))

/**
 * False until the text can be drawn at once: with what sets its formulas, and past the app's
 * rich-preview size, which blocks for seconds, not before the reader sees the page working.
 */
export function useReadyToDraw(markdown: string): boolean {
  const [isReady, setIsReady] = useState(
    () => !exceedsMarkdownRichModeSizeLimit(markdown) && !hasShareMath(markdown)
  )
  useEffect(() => {
    if (isReady) {
      return
    }
    let isGone = false
    const math = hasShareMath(markdown) ? loadShareMath().catch(() => undefined) : undefined
    void Promise.all([nextPaint(), math]).then(() => {
      if (!isGone) {
        setIsReady(true)
      }
    })
    return () => {
      isGone = true
    }
  }, [isReady, markdown])
  return isReady
}

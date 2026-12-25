import { useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { isDrawnInReading } from './drawn-in-reading'
import { MobileKeptView } from './MobileKeptView'

/**
 * The preview of a document, or what is shown `instead`: its source, or its editor. One with a page
 * in it stays behind that, once it was seen, so that what the reader did there is not lost.
 */
export function MobileKeptPreview({
  content,
  instead,
  follows,
  children
}: {
  content: string
  instead: ReactNode | null
  follows: unknown
  children: ReactNode
}) {
  const isDrawn = useMemo(() => isDrawnInReading(content), [content])
  const [wasSeen, setWasSeen] = useState(false)
  if (instead === null && !wasSeen) {
    setWasSeen(true)
  }
  if (!isDrawn) {
    return instead ?? children
  }
  return (
    <View style={FRAME_STYLE}>
      {wasSeen ? (
        <MobileKeptView shown={instead === null} follows={follows}>
          {children}
        </MobileKeptView>
      ) : null}
      {instead}
    </View>
  )
}

const FRAME_STYLE = { flex: 1 }

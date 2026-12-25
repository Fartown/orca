import { useEffect, useState } from 'react'
import { useRouteShown } from '../../navigation/route-shown'

/** Shows a message once the reader is there to see it: one shown before that would be over by then. */
export function useToastWhenSeen(showToast: (message: string) => void): (message: string) => void {
  const isSeen = useRouteShown()
  const [waiting, setWaiting] = useState<string | null>(null)
  useEffect(() => {
    if (waiting !== null && isSeen) {
      setWaiting(null)
      showToast(waiting)
    }
  }, [isSeen, showToast, waiting])
  return setWaiting
}

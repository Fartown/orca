import { useCallback, useRef, useState } from 'react'
import type { BoardOutcome } from './board-export'

/** Does one thing at a time that the reader asked for, and tells how the last one ended. */
export function useBoardOutcome(): {
  outcome: BoardOutcome | null
  /** What is being done now. */
  running: string | null
  run: (name: string, act: () => Promise<BoardOutcome>) => void
  /** Forgets how the last one ended, also when it still has to. */
  clear: () => void
} {
  const [outcome, setOutcome] = useState<BoardOutcome | null>(null)
  const [running, setRunning] = useState<string | null>(null)
  const busy = useRef(false)
  const asked = useRef(0)
  const clear = useCallback(() => {
    asked.current += 1
    setOutcome(null)
  }, [])
  const run = useCallback(
    (name: string, act: () => Promise<BoardOutcome>) => {
      if (busy.current) {
        return
      }
      clear()
      const turn = asked.current
      busy.current = true
      setRunning(name)
      void act().then((ended) => {
        busy.current = false
        setRunning(null)
        if (turn === asked.current) {
          setOutcome(ended)
        }
      })
    },
    [clear]
  )
  return { outcome, running, run, clear }
}

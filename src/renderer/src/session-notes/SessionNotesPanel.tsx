import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import type { SessionNotesResult } from '../../../shared/session-notes/contract'
import { subscribeToNoteChanges } from './changes'
import { NoteForm, NoteRow } from './NoteRow'
import {
  resolveNoteSession,
  runNotes,
  useNoteLocation,
  type NoteSession,
  type NoteLocation
} from './session'

export default function SessionNotesPanel(): React.JSX.Element {
  const t = useTranslate()
  const location = useNoteLocation()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!location || location === 'offline' ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {location === 'offline'
            ? t('sessionNotes.offline', 'Reconnect to the host to use notes.')
            : t('sessionNotes.unavailable', 'Open an agent session to use notes.')}
        </p>
      ) : (
        <Notes key={JSON.stringify(location)} location={location} />
      )}
    </div>
  )
}

function Notes({ location }: { location: NoteLocation }) {
  const t = useTranslate()
  const [session, setSession] = useState<NoteSession | null>()
  const [result, setResult] = useState<SessionNotesResult>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    let revision = 0

    async function open() {
      const owner = await resolveNoteSession(location)
      if (disposed) {
        return
      }
      if (!owner) {
        setSession(null)
        return
      }
      let id: string | undefined
      const refresh = async () => {
        if (disposed || !owner.isCurrent()) {
          return
        }
        revision += 1
        const request = revision
        try {
          const snapshot = await runNotes(owner, { op: 'list', sessionId: owner.sessionId })
          if (!disposed && request === revision) {
            id = snapshot.sessionId
            setResult(snapshot)
            setFailed(false)
          }
        } catch {
          if (!disposed && request === revision) {
            setFailed(true)
          }
        }
      }
      unsubscribe = subscribeToNoteChanges(owner.target, (changed) => {
        if (!id || !changed || changed === id) {
          void refresh()
        }
      })
      setSession({ ...owner, refresh: () => void refresh() })
      await refresh()
    }

    void open().catch(() => {
      if (!disposed) {
        setFailed(true)
      }
    })
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [location, retry])

  if (failed) {
    return (
      <div className="flex items-center gap-2 px-3 text-xs text-muted-foreground" role="alert">
        {t('sessionNotes.loadFailed', 'Could not load notes.')}
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            setFailed(false)
            setRetry(retry + 1)
          }}
        >
          {t('common.retry', 'Retry')}
        </Button>
      </div>
    )
  }
  if (session === null) {
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {t('sessionNotes.unavailable', 'Open an agent session to use notes.')}
      </p>
    )
  }
  if (!session || !result) {
    return (
      <div
        className="flex justify-center p-4"
        role="status"
        aria-label={t('common.loading', 'Loading…')}
      >
        <LoadingSpinner className="size-4" />
      </div>
    )
  }
  return (
    <>
      <div className="px-3 pt-2 pb-1.5">
        <NoteForm session={session} />
      </div>
      {result.notes.length === 0 ? (
        <p className="px-3 py-3 text-xs text-muted-foreground">
          {t('sessionNotes.empty', 'You can also select text in chat and choose “Add to notes”.')}
        </p>
      ) : (
        <ul className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {result.notes.map((note) => (
            <NoteRow key={note.id} session={session} note={note} />
          ))}
        </ul>
      )}
    </>
  )
}

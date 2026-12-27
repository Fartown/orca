// A local rule as automation.create and automation.update take it; assertLocalTrigger checks limits.
import * as z from 'zod'
import { LOCAL_EVENT_SOURCE_ID_PATTERN } from './local-event-source-id-pattern'

export function createLocalTriggerSchema() {
  const filterText = z.string().min(1)
  return z
    .object({
      id: filterText,
      source: z.literal('local'),
      event: z.literal('event'),
      provider: z.string().regex(LOCAL_EVENT_SOURCE_ID_PATTERN),
      kind: z.string().regex(LOCAL_EVENT_SOURCE_ID_PATTERN),
      in: z.array(filterText).optional(),
      textContains: filterText.optional(),
      from: z.array(filterText).optional(),
      names: z.record(z.string(), z.string()).optional()
    })
    .strict()
}

/** Every rule is a local one, so each run's event has a thread its provider posts to. */
export function onlyLocalTriggers(triggers: readonly { source: string }[] | undefined): boolean {
  return (
    Boolean(triggers?.length) && (triggers ?? []).every((trigger) => trigger.source === 'local')
  )
}

/** Whether a rule's results may go to its event's thread: a local source's provider posts to its
 *  own threads, without Orca Cloud. */
export function threadsFor(
  cloudTakesThreads: () => boolean,
  triggers: readonly { source: string }[] | undefined
): () => boolean {
  return () => cloudTakesThreads() || onlyLocalTriggers(triggers)
}

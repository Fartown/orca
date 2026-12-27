// `--on "local.<provider>.<kind> in=… contains=… from=…"`: a rule on a local event source, which a
// provider on this machine reads and this host matches itself.
import { createHash } from 'node:crypto'
import type { AutomationLocalTrigger } from '../../shared/local-event-sources/automation-local-triggers'
import { LOCAL_EVENT_SOURCE_ID_PATTERN } from '../../shared/local-event-sources/local-event-source-id-pattern'
import { RuntimeClientError } from '../runtime/connection/types'

type Entry = readonly [key: string, value: string, ...written: string[]]

const KEYS = ['in', 'contains', 'from'] as const

function invalid(message: string): RuntimeClientError {
  return new RuntimeClientError('invalid_argument', message)
}

/** `local.<provider>.<kind>`; null for any other event name. */
export function localEventHead(head: string): { provider: string; kind: string } | null {
  const [source, provider, kind, ...more] = head.split('.')
  return source === 'local' &&
    more.length === 0 &&
    LOCAL_EVENT_SOURCE_ID_PATTERN.test(provider ?? '') &&
    LOCAL_EVENT_SOURCE_ID_PATTERN.test(kind ?? '')
    ? { provider, kind }
    : null
}

function listOf(spec: string, key: string, raw: string | undefined): string[] | undefined {
  if (raw === undefined) {
    return undefined
  }
  const list = raw.split(',').map((entry) => entry.trim())
  // A blank entry would silently widen the rule to everywhere or everyone.
  if (list.some((entry) => !entry)) {
    throw invalid(`--on "${spec}" needs ${key}= to list values, separated by commas.`)
  }
  return [...new Set(list)].sort()
}

export function parseLocalTrigger(
  spec: string,
  head: { provider: string; kind: string },
  entries: readonly Entry[]
): AutomationLocalTrigger {
  const values = new Map<(typeof KEYS)[number], string>()
  for (const [key, value] of entries) {
    const known = KEYS.find((entry) => entry === key)
    if (!known) {
      throw invalid(
        `Unknown filter "${key}=" in --on "${spec}". Use ${KEYS.map((entry) => `${entry}=`).join(', ')}.`
      )
    }
    if (values.has(known) || !value.trim()) {
      throw invalid(`--on "${spec}" needs one value for ${known}=.`)
    }
    values.set(known, value.trim())
  }
  const places = listOf(spec, 'in', values.get('in'))
  const people = listOf(spec, 'from', values.get('from'))
  const rule: Omit<AutomationLocalTrigger, 'id'> = {
    source: 'local',
    event: 'event',
    ...head,
    ...(places ? { in: places } : {}),
    ...(values.has('contains') ? { textContains: values.get('contains') } : {}),
    ...(people ? { from: people } : {})
  }
  // An unchanged rule keeps its id, so run history still names it.
  const digest = createHash('sha256').update(JSON.stringify(rule)).digest('hex')
  return { id: `on-${digest.slice(0, 16)}`, ...rule }
}

export function formatLocalTrigger(
  trigger: AutomationLocalTrigger,
  quote: (value: string) => string
): string {
  return [
    `local.${trigger.provider}.${trigger.kind}`,
    ...(trigger.in?.length ? [`in=${quote(trigger.in.join(','))}`] : []),
    ...(trigger.textContains ? [`contains=${quote(trigger.textContains)}`] : []),
    ...(trigger.from?.length ? [`from=${quote(trigger.from.join(','))}`] : [])
  ].join(' ')
}

export function describeLocalTrigger(trigger: AutomationLocalTrigger): string {
  const named = (values: readonly string[]) =>
    values.map((value) => trigger.names?.[value] ?? value).join(', ')
  return [
    `a ${trigger.kind} event from ${trigger.provider} (read on this computer)`,
    ...(trigger.in?.length ? [`in ${named(trigger.in)}`] : []),
    ...(trigger.textContains ? [`containing "${trigger.textContains}"`] : []),
    ...(trigger.from?.length ? [`from ${named(trigger.from)}`] : [])
  ].join(', ')
}

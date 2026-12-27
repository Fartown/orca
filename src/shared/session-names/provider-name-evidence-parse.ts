import type { ProviderNameEvidence } from './session-name-contract'

// Apart from the naming rules: startup reads saved sessions with it.
export function parseProviderNameEvidence(value: unknown): ProviderNameEvidence | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const record = value as Record<string, unknown>
  if (record.kind === 'absent' || record.kind === 'cleared' || record.kind === 'unavailable') {
    return { kind: record.kind }
  }
  if (
    record.kind === 'named' &&
    typeof record.title === 'string' &&
    record.title.trim() &&
    record.title.length <= 512 &&
    typeof record.field === 'string' &&
    record.field.trim() &&
    record.field.length <= 128
  ) {
    return { kind: 'named', title: record.title.trim(), field: record.field.trim() }
  }
  return undefined
}

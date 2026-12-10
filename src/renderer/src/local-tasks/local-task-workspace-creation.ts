/** The picked task's prompt joined to the composer note: sent on launch, or left as a draft. */
export function taskLaunchPrompts(
  agent: unknown,
  note: string,
  launchPrompt: string,
  delivery: 'draft' | 'auto-submit' | undefined
): { prompt: string; draftPrompt: string | null } | undefined {
  if (!agent) {
    return undefined
  }
  const text = [note, launchPrompt].filter(Boolean).join('\n\n')
  return delivery === 'auto-submit'
    ? { prompt: text, draftPrompt: null }
    : { prompt: '', draftPrompt: text }
}

/** Tells the task which workspace creation it started; a finished handoff starts none. */
export function reportTaskCreation(
  creationId: string | null,
  onCreationStarted: ((creationId: string) => void) | undefined
): void {
  if (creationId) {
    onCreationStarted?.(creationId)
  }
}

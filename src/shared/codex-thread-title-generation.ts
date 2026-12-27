const CODEX_THREAD_TITLE_PROMPT_PREFIX = 'Generate a concise, single-line task title of at most '
const CODEX_THREAD_TITLE_PROMPT_MARKER = 'Start with an imperative verb.'

export function isCodexThreadTitleGenerationPrompt(prompt: string | null | undefined): boolean {
  const text = prompt?.trimStart()
  return Boolean(
    text?.startsWith(CODEX_THREAD_TITLE_PROMPT_PREFIX) &&
    text.includes(CODEX_THREAD_TITLE_PROMPT_MARKER)
  )
}

export function buildTraeNestedHookGuard(target: 'posix' | 'win32'): string[] {
  // TRAE CLI injects TRAECLI_THREAD_ID into shell tools as Codex does CODEX_THREAD_ID; a traecli
  // nested in either agent's shell tool must not take over the pane. Windows skips without a drain.
  return target === 'win32'
    ? ['if defined TRAECLI_THREAD_ID exit /b 0', 'if defined CODEX_THREAD_ID exit /b 0']
    : [
        'if [ -n "${TRAECLI_THREAD_ID:-}" ] || [ -n "${CODEX_THREAD_ID:-}" ]; then',
        '  exit 0',
        'fi'
      ]
}

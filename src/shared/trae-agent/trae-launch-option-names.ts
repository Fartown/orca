// TRAE CLI 0.221.0 `traecli --help`: options that set or widen its approval and sandbox policy.
export const TRAE_PERMISSION_CARRIERS = [
  '--permission-mode',
  '-a',
  '--ask-for-approval',
  '-s',
  '--sandbox',
  '-y',
  '--dangerously-bypass-approvals-and-sandbox',
  '--yolo'
] as const

// Root options that consume the next word, so that word is a value and not a prompt.
export const TRAE_LAUNCH_VALUE_OPTIONS = [
  '--permission-mode',
  '-a',
  '--ask-for-approval',
  '-s',
  '--sandbox',
  '-c',
  '--config',
  '-m',
  '--model',
  '-p',
  '--profile',
  '-C',
  '--cd',
  '--add-dir',
  '--enable',
  '--disable'
] as const

export const TRAE_LAUNCH_SWITCHES = ['--search', '--no-alt-screen', '--no-daemon'] as const

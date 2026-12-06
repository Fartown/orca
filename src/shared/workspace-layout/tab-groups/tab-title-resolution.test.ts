import { describe, expect, it } from 'vitest'
import { resolvePaneHeaderTitle } from '../../agent-status/presentation/pane-header-title'
import {
  applyPlainShellDisambiguation,
  disambiguatePlainShellTabTitles,
  resolveTerminalTabTitle,
  resolveUnifiedTabLabel,
  type PlainShellDisambiguationTab
} from './tab-title-resolution'

const ORCA_WORKTREE = 'repo-1::/Users/dev/code/orca'
const FOLDER_WORKSPACE =
  'repo-1::/Users/dev/demo/web::workspace:11111111-1111-4111-8111-111111111111'
const WINDOWS_WORKTREE = 'repo-1::C:\\Users\\dev\\orca'

describe('tab-title-resolution', () => {
  it('matches the focused pane header folder name for plain shell tabs', () => {
    const cases = [
      {
        title: 'Terminal 2',
        defaultTitle: 'Terminal 2',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      {
        title: 'Terminal 1',
        defaultTitle: 'Terminal 1',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      {
        title: 'zsh',
        defaultTitle: 'Terminal 2',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      {
        title: '-zsh',
        defaultTitle: 'Terminal 2',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      {
        title: '/bin/bash',
        defaultTitle: 'Terminal 2',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      {
        title: 'pwsh.exe',
        defaultTitle: 'Terminal 2',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      {
        title: 'MINGW64:/c/Users/dev/orca',
        defaultTitle: 'Terminal 2',
        folder: '/Users/dev/code/orca',
        expected: 'orca'
      },
      { title: '', defaultTitle: 'Terminal 2', folder: '/Users/dev/code/orca', expected: 'orca' }
    ]

    for (const c of cases) {
      const paneHeader = resolvePaneHeaderTitle({
        oscTitle: c.title,
        defaultTitle: c.defaultTitle,
        folderPath: c.folder
      }).title
      const tabTitle = resolveTerminalTabTitle(
        {
          title: c.title,
          defaultTitle: c.defaultTitle,
          worktreeId: ORCA_WORKTREE
        },
        true,
        c.defaultTitle
      )
      expect(paneHeader).toBe(c.expected)
      expect(tabTitle).toBe(paneHeader)
    }
  })

  it('prefers startupCwd over worktree path and handles folder workspaces and Windows paths', () => {
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          worktreeId: ORCA_WORKTREE,
          startupCwd: '/Users/dev/code/orca/apps/desktop'
        },
        true
      )
    ).toBe('desktop')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 1',
          defaultTitle: 'Terminal 1',
          worktreeId: FOLDER_WORKSPACE
        },
        true
      )
    ).toBe('web')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 1',
          defaultTitle: 'Terminal 1',
          worktreeId: WINDOWS_WORKTREE
        },
        true
      )
    ).toBe('orca')
  })

  it('keeps user renames, quick commands, agent titles, and meaningful shell titles winning', () => {
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          customTitle: 'Backend',
          quickCommandLabel: 'Dev Server',
          aiVaultTitle: {
            title: 'Session Name',
            kind: 'named',
            agent: 'claude',
            sessionId: 'sess-1'
          },
          generatedTitle: 'Generated Name',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Backend')

    // Even an explicit user rename to "Terminal 2" is preserved.
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          customTitle: 'Terminal 2',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Terminal 2')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          quickCommandLabel: 'Dev Server',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Dev Server')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          aiVaultTitle: {
            title: 'Fix git fetch lock',
            kind: 'named',
            agent: 'claude',
            sessionId: 'sess-2'
          },
          quickCommandLabel: 'Dev Server',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Fix git fetch lock')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          generatedTitle: 'Investigate CI failure',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Investigate CI failure')

    // Generated titles disabled -> plain shell falls back to folder name.
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          generatedTitle: 'Investigate CI failure',
          worktreeId: ORCA_WORKTREE
        },
        false
      )
    ).toBe('orca')

    // Meaningful shell title wins over folder name.
    expect(
      resolveTerminalTabTitle(
        {
          title: 'pnpm dev',
          defaultTitle: 'Terminal 2',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('pnpm dev')

    // Live agent OSC title keeps its raw leading decoration for tab agent/activity hooks.
    expect(
      resolveTerminalTabTitle(
        {
          title: '⠂ Fix git fetch maintenance lock',
          defaultTitle: 'Terminal 1',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('⠂ Fix git fetch maintenance lock')

    // Bare agent status glyph is not replaced by folder name.
    expect(
      resolveTerminalTabTitle(
        {
          title: '✳',
          defaultTitle: 'Terminal 1',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('✳')

    // A tab launched for an agent is not a plain shell tab.
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 1',
          defaultTitle: 'Terminal 1',
          launchAgent: 'claude',
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Terminal 1')
  })

  it('restores saved plain-shell tabs to their folder name while keeping saved custom and shell titles', () => {
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          customTitle: null,
          worktreeId: ORCA_WORKTREE
        },
        false
      )
    ).toBe('orca')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'pnpm dev',
          defaultTitle: 'Terminal 2',
          customTitle: null,
          worktreeId: ORCA_WORKTREE
        },
        false
      )
    ).toBe('pnpm dev')

    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          customTitle: 'Logs',
          worktreeId: ORCA_WORKTREE
        },
        false
      )
    ).toBe('Logs')
  })

  it('falls back to live title or caller fallback when no folder path is available', () => {
    expect(
      resolveTerminalTabTitle(
        {
          title: 'Terminal 2',
          defaultTitle: 'Terminal 2',
          worktreeId: 'wt-without-path'
        },
        true,
        'Terminal'
      )
    ).toBe('Terminal 2')

    expect(
      resolveTerminalTabTitle(
        {
          title: '',
          defaultTitle: 'Terminal 2'
        },
        true,
        'Terminal'
      )
    ).toBe('Terminal')
  })

  it('applies folder fallback to terminal unified tabs only, never editor or browser tabs', () => {
    expect(
      resolveUnifiedTabLabel(
        {
          contentType: 'terminal',
          label: 'Terminal 2',
          customLabel: null,
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('orca')

    expect(
      resolveUnifiedTabLabel(
        {
          contentType: 'editor',
          label: 'zsh',
          customLabel: null,
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('zsh')

    expect(
      resolveUnifiedTabLabel(
        {
          contentType: 'browser',
          label: 'Terminal 1',
          customLabel: null,
          worktreeId: ORCA_WORKTREE
        },
        true
      )
    ).toBe('Terminal 1')
  })

  describe('disambiguatePlainShellTabTitles', () => {
    const shellTab = (
      id: string,
      createdAt: number,
      extra: Partial<PlainShellDisambiguationTab> = {}
    ): PlainShellDisambiguationTab => ({
      id,
      createdAt,
      title: extra.defaultTitle ?? 'Terminal 1',
      defaultTitle: 'Terminal 1',
      customTitle: null,
      worktreeId: ORCA_WORKTREE,
      ...extra
    })

    const labelsOf = (tabs: readonly PlainShellDisambiguationTab[], enabled = true) =>
      Object.fromEntries(
        Array.from(disambiguatePlainShellTabTitles(tabs, enabled), ([id, entry]) => [
          id,
          entry.label
        ])
      )

    it('adds no suffix when only one plain-shell tab uses a folder title', () => {
      const onlyOne = [
        shellTab('t1', 100, { defaultTitle: 'Terminal 2' }),
        // A user rename or agent tab sharing the word "orca" is not a plain-shell fallback.
        shellTab('t2', 200, { defaultTitle: 'Terminal 3', customTitle: 'orca' }),
        shellTab('t3', 300, { defaultTitle: 'Terminal 4', title: 'pnpm dev' })
      ]
      expect(disambiguatePlainShellTabTitles(onlyOne, true).size).toBe(0)
    })

    it('numbers colliding plain-shell tabs stably across reorder, close, and sibling commands', () => {
      const t1 = shellTab('t1', 100, { defaultTitle: 'Terminal 1' })
      const t2 = shellTab('t2', 200, { defaultTitle: 'Terminal 2' })
      const t3 = shellTab('t3', 300, { defaultTitle: 'Terminal 3' })

      expect(labelsOf([t1, t2, t3])).toEqual({
        t1: 'orca',
        t2: 'orca · 2',
        t3: 'orca · 3'
      })

      // Reordering tabs in the strip keeps every label unchanged.
      expect(labelsOf([t3, t1, t2])).toEqual({
        t1: 'orca',
        t2: 'orca · 2',
        t3: 'orca · 3'
      })

      // Closing the middle tab does not renumber t3.
      expect(labelsOf([t1, t3])).toEqual({
        t1: 'orca',
        t3: 'orca · 3'
      })

      // Closing the first tab does not renumber t2 or t3.
      expect(labelsOf([t2, t3])).toEqual({
        t2: 'orca · 2',
        t3: 'orca · 3'
      })

      // Running a command in t2 leaves t1 and t3 untouched.
      const t2Running = { ...t2, title: 'pnpm dev' }
      expect(labelsOf([t1, t2Running, t3])).toEqual({
        t1: 'orca',
        t3: 'orca · 3'
      })

      // Closing down to a single plain-shell tab drops the suffix completely.
      expect(disambiguatePlainShellTabTitles([t3], true).size).toBe(0)
    })

    it('keeps different folders separate and falls back to creation order when defaultTitle is absent', () => {
      const orca1 = shellTab('a', 100, { defaultTitle: undefined, title: 'zsh' })
      const orca2 = shellTab('b', 200, { defaultTitle: undefined, title: 'zsh' })
      const webOnly = shellTab('c', 300, {
        defaultTitle: 'Terminal 3',
        startupCwd: '/Users/dev/code/orca/apps/web'
      })

      // Even when passed out of creation order, createdAt decides 1 vs 2.
      expect(labelsOf([orca2, webOnly, orca1])).toEqual({
        a: 'orca',
        b: 'orca · 2'
      })
    })

    it('preserves disambiguation across live bare-shell titles and drops it on meaningful commands', () => {
      const t1 = shellTab('t1', 100, { defaultTitle: 'Terminal 1' })
      const t2 = shellTab('t2', 200, { defaultTitle: 'Terminal 2' })
      const disambiguated = disambiguatePlainShellTabTitles([t1, t2], true).get('t2')
      expect(disambiguated).toEqual({ label: 'orca · 2', baseTitle: 'orca' })

      for (const liveTitle of ['zsh', '-bash', 'pwsh.exe', 'MINGW64:/c/Users/dev/orca', '']) {
        expect(
          applyPlainShellDisambiguation({ ...t2, title: liveTitle }, true, disambiguated)
        ).toBe('orca · 2')
      }

      // Meaningful command overrides the suffix; returning to a bare shell restores it.
      expect(applyPlainShellDisambiguation({ ...t2, title: 'pnpm dev' }, true, disambiguated)).toBe(
        'pnpm dev'
      )
      expect(applyPlainShellDisambiguation({ ...t2, title: 'zsh' }, true, disambiguated)).toBe(
        'orca · 2'
      )

      // Custom rename or agent title wins over disambiguation.
      expect(
        applyPlainShellDisambiguation(
          { ...t2, title: 'zsh', customTitle: 'backend' },
          true,
          disambiguated
        )
      ).toBe('backend')
      expect(
        applyPlainShellDisambiguation(
          { ...t2, title: 'Claude Code', customTitle: null },
          true,
          disambiguated
        )
      ).toBe('Claude Code')
    })
  })
})

describe('tab title session-name order', () => {
  it('uses live terminal titles when generated titles are disabled', () => {
    expect(
      resolveTerminalTabTitle(
        { customTitle: null, generatedTitle: 'Refactor auth', title: 'Claude working' },
        false
      )
    ).toBe('Claude working')
  })

  it('places generated titles between manual and live titles when enabled', () => {
    expect(
      resolveTerminalTabTitle(
        { customTitle: null, generatedTitle: 'Refactor auth', title: 'Claude working' },
        true
      )
    ).toBe('Refactor auth')
    expect(
      resolveTerminalTabTitle(
        { customTitle: 'Payments', generatedTitle: 'Refactor auth', title: 'Claude working' },
        true
      )
    ).toBe('Payments')
  })

  it('uses meaningful native OpenCode session titles before generated titles', () => {
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: null,
          generatedTitle: 'Refactor auth',
          title: 'OC | Native Stable Session'
        },
        true
      )
    ).toBe('OC | Native Stable Session')
  })

  it('keeps generated titles ahead of generic OpenCode titles', () => {
    expect(
      resolveTerminalTabTitle(
        { customTitle: null, generatedTitle: 'Refactor auth', title: 'OpenCode' },
        true
      )
    ).toBe('Refactor auth')
  })

  it('places quick command labels between manual and generated titles', () => {
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: null,
          quickCommandLabel: 'Run tests',
          generatedTitle: 'Refactor auth',
          title: 'pnpm test'
        },
        true
      )
    ).toBe('Run tests')
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: 'Manual label',
          quickCommandLabel: 'Run tests',
          generatedTitle: 'Refactor auth',
          title: 'pnpm test'
        },
        true
      )
    ).toBe('Manual label')
  })

  it('keeps a Codex thread name stable across activity plus project OSC titles', () => {
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: null,
          aiVaultTitle: {
            agent: 'codex',
            sessionId: 'codex-session',
            title: 'Repair provider-native tab titles'
          },
          title: '⠋ albacore'
        },
        false
      )
    ).toBe('Repair provider-native tab titles')
  })

  it('leaves plain terminals without an agent untouched', () => {
    expect(
      resolveTerminalTabTitle(
        { customTitle: null, defaultTitle: 'Terminal 3', title: '~/dev/orca' },
        false,
        '~/dev/orca'
      )
    ).toBe('~/dev/orca')
  })

  it('uses the identity fallback instead of spinner or cwd noise', () => {
    const aiVaultTitle = {
      agent: 'codex' as const,
      sessionId: '01a0420e-rest',
      title: 'Codex 01a0420e',
      source: 'provider' as const
    }
    expect(
      resolveTerminalTabTitle({ customTitle: null, aiVaultTitle, title: '⠋ ~/dev/orca' }, false)
    ).toBe('Codex 01a0420e')
    expect(
      resolveUnifiedTabLabel({ customLabel: null, aiVaultTitle, label: 'Codex working' }, false)
    ).toBe('Codex 01a0420e')
  })

  it('puts a manual rename ahead of Provider names, and those ahead of quick-command labels', () => {
    const aiVaultTitle = {
      agent: 'claude' as const,
      sessionId: 'claude-session',
      title: 'Claude conversation'
    }
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: 'Manual label',
          quickCommandLabel: 'Run tests',
          aiVaultTitle,
          title: 'claude working'
        },
        false
      )
    ).toBe('Manual label')
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: null,
          quickCommandLabel: 'Run tests',
          aiVaultTitle,
          title: 'claude working'
        },
        false
      )
    ).toBe('Claude conversation')
  })

  it('does not let an OpenCode OSC title override a bound Codex name', () => {
    const aiVaultTitle = {
      agent: 'codex' as const,
      sessionId: 'codex-session',
      title: 'Codex conversation'
    }
    expect(
      resolveTerminalTabTitle(
        {
          customTitle: null,
          aiVaultTitle,
          generatedTitle: 'Orca generated',
          title: 'OC | OpenCode native'
        },
        true
      )
    ).toBe('Codex conversation')
    expect(
      resolveTerminalTabTitle(
        { customTitle: null, generatedTitle: 'Orca generated', title: '⠋ albacore' },
        true
      )
    ).toBe('Orca generated')
  })

  it('uses the same priority for unified tab labels', () => {
    expect(
      resolveUnifiedTabLabel(
        { customLabel: null, generatedLabel: 'Fix flaky tests', label: 'Codex working' },
        true
      )
    ).toBe('Fix flaky tests')
  })

  it('uses quick command labels before generated unified labels', () => {
    expect(
      resolveUnifiedTabLabel(
        {
          customLabel: null,
          quickCommandLabel: 'Run build',
          generatedLabel: 'Fix flaky tests',
          label: 'Codex working'
        },
        true
      )
    ).toBe('Run build')
  })

  it('uses meaningful native OpenCode labels before generated unified labels', () => {
    expect(
      resolveUnifiedTabLabel(
        {
          customLabel: null,
          generatedLabel: 'Fix flaky tests',
          label: 'OC | Native Stable Session'
        },
        true
      )
    ).toBe('OC | Native Stable Session')
  })

  it('puts a manual label ahead of native OpenCode names, and those ahead of command labels', () => {
    expect(
      resolveUnifiedTabLabel(
        {
          customLabel: 'Manual label',
          quickCommandLabel: 'Run build',
          generatedLabel: 'Fix flaky tests',
          label: 'OC | Native Stable Session'
        },
        true
      )
    ).toBe('Manual label')
    expect(
      resolveUnifiedTabLabel(
        {
          customLabel: null,
          quickCommandLabel: 'Run build',
          generatedLabel: 'Fix flaky tests',
          label: 'OC | Native Stable Session'
        },
        true
      )
    ).toBe('OC | Native Stable Session')
  })
})

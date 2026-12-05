# Checks

- **Gate**: `pnpm check:changed` runs format, lint, typecheck, the tests that import your changes, and the ratchets your paths select, and prints only failures. Run it once when you are done editing (and again after a rebase or fix), then push. A pass is cached, so don't rerun it "to be sure", and don't also run `pnpm tc`, `pnpm lint`, or the full suite. Never `--no-verify`.
- **While iterating**: run only what you touched: `pnpm test <file.test.ts> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `pnpm exec oxlint <files>`, `pnpm exec oxfmt --write <files>`. Transitive tests and the full suite are CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- Run checks in the foreground with `timeout 900`. Don't background them and poll with `sleep`.
- Stacked PRs: `ORCA_CODE_QUALITY_BASE=<ref>` or `--base=<ref>`; `--base=HEAD` covers only uncommitted edits.
- CI: `gh pr checks --watch` or `gh run watch <id> --compact --exit-status` (no polling). Read failures with `gh run view <id> --log-failed`; for long logs, filter with `grep -nE "error|FAIL|✗"` instead of tailing.

# Repo Rules

- Ensure main is always releasable
- Never break the CI. If it's broken, merge fixes.
- **Tests are the exception.** Prove a change by running it (app via CDP screenshot, CLI, script), not by committing a test. Commit one only for logic where a silent regression is costly: parsers/codecs/round-trips, security boundaries (escaping, path traversal, auth, crypto), persistence/migrations/data loss, concurrency or state-machine invariants, cross-platform paths. It must call real code with minimal mocks, hardcode its expectations, and fail if the fix is reverted; prefer one invariant over many examples. Never test UI behavior ("button does X"), wiring/IPC glue, mock calls, copy, constants, or timing. Critical user flows belong in the golden E2E journeys (`tests/e2e/golden-journeys`), not unit tests. Delete low-value tests you touch instead of updating them. Perf contracts: `*.performance.test.*` only ([rules](./docs/agents-md-refs/test-antipatterns.md#perf-contracts)); more in [anti-patterns](./docs/agents-md-refs/test-antipatterns.md).

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `ORCA_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use the `$electron` skill and Playwright CDP for rendered Orca UI checks. Do not use computer-use for Orca UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).
- Screenshots/GIFs: dev build with seeded data, fixtures or mockups only; never real data.

# Code Style

## Reuse Before Reimplementing

Before writing new logic at any scale extend or generalize it instead of building a parallel version.

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

## File and Module Naming

Never use vague names like `helpers`, `utils`, `common`, `misc`, or `shared-stuff` for files, folders, or modules. They carry zero info and tend to become dumping grounds. Name files after what they _actually_ contain — prefer the concrete domain concept (e.g. `tab-group-state.ts`, `terminal-orphan-cleanup.ts`) over the generic role (`tabs-helpers.ts`, `terminal-utils.ts`). If you find yourself reaching for `helpers`, the file probably has more than one responsibility and should be split, or there's a better name hiding in the code that describes what the functions operate on.

# First Class Citizens

Every change must consider these areas:

1. Cross-Platform Support (mac/linux/windows)
   - Guard platform-specific behavior at runtime; use platform-aware shortcuts, paths, and existing process wrappers. Before changing platform-specific code, processes, shells, shortcuts, paths, or native modules, read [`docs/agents-md-refs/cross-platform-support.md`](./docs/agents-md-refs/cross-platform-support.md).
2. Remote hosts
   - Features should work locally and on remote hosts
3. Mobile
4. Folder Workspaces
   - Don't assume every workspace is a git worktree.

## SSH Use Case

All changes must consider the SSH use case. Don't assume local-only execution. Before changing anything that reports on, stops, or lists remote work, the execution host owns everything that touches execution, and loss of contact is never evidence of process death — the verdict vocabulary is `live` / `unverifiable` / `exited`, with no synonyms.

Every fork feature must work for both local access and SSH access (the Orca client on one machine, the workspace, files, or services on an SSH-connected machine); a feature that covers only one is not done. Its requirements, design, test cases, and real-app validation must each cover the SSH scenario, and the design must state which machine owns every file, `127.0.0.1` port, environment variable, config, and service it touches. See rule 7 in [`docs/reference/fork-maintenance.md`](./docs/reference/fork-maintenance.md#6-日常规则).

Standing up that SSH scenario is yours, not the user's. A root-run sshd already listens on
`127.0.0.1:2222` and an isolated app instance covers the rest — see
[`docs/reference/ssh-real-app-validation.md`](./docs/reference/ssh-real-app-validation.md) for the
fixtures and the traps (a self-started user-level sshd cannot launch the relay). Do not close out a
change by asking the user to verify the SSH path on their machine.

## Remote Host Reads

A feature never reconnects, retries, or backs off against a host on its own, and never reads a host that is out of contact. Reachability and reconnection belong to the shared connection layer; a feature only follows its verdicts:

- A paired runtime is read only while `getReachableRuntimeEnvironmentIds` lists it; an SSH host only while its `sshConnectionStates` entry is `connected`. Per-host subscriptions go through `createRuntimeClientEventsSync`.
- Coming back into contact is what triggers the next read — not a timer and not a failed request.
- Prefer host-pushed change notices over polling. A feature that still polls polls only hosts in contact.

Why: a feature that re-requested on every failure turned one unreachable host into ~900 requests/s and froze the client (Issues, 2026-09).

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).

# Fork Maintenance

This checkout is the `Fartown/orca` fork of `stablyai/orca` (`origin`). It carries its own features on top of upstream; the full rules are in [`docs/reference/fork-maintenance.md`](./docs/reference/fork-maintenance.md).

- **Read [`config/fork-features.jsonc`](./config/fork-features.jsonc) before touching anything it lists.** Every fork feature's entry files, seams, tests and journal are registered there, and `pnpm check:fork-features` fails when any of them disappears. Never delete, stub out, or "simplify away" a registered feature to make a merge, a refactor, or a test pass. Removing a feature is a decision: change the registry and its policy first, record it in the feature's `docs/issue/**/journal.md`, then delete code.
- **Branches**: `main` is a pure upstream mirror and is never committed to. Work happens on branches cut from `fork/integration` (any name), one worktree per branch, merged back by a PR that links its issue. Do not mix features in one branch or one working tree. Only `pnpm sync:upstream` merges, and fixes pushed with them to get the gates green, land on `fork/integration` directly: integration release notes show users each PR title grouped under its `type(feature-id)` scope.
- **Touch upstream files only at seams.** New code goes under a feature-owned path (`src/main/<feature>/`, `src/shared/<feature>/`, `src/renderer/src/<feature>/`, `src/renderer/src/components/<feature>/`). If an upstream file must change, keep it to a registration point and add it to the feature's `seams` and to the `fork-integration-scope` allowlist in `config/architecture-policies.jsonc`. `pnpm check:architecture-policies` rejects anything else.
- **Syncing upstream** is `pnpm sync:upstream` from a clean `fork/integration`. When it stops on conflicts, resolve them so every registered feature keeps working, commit the merge (`git add -A && git commit`; worktree-scope rules read an uncommitted merge as one giant edit), and re-run the script so every gate and feature check runs. If a seam moved to a new upstream file, register that file in the feature's `seams` and the budget allowlist. Never resolve a conflict by taking the upstream side of a seam wholesale.
- **Formatting churn is not a change.** After a repository-wide `oxfmt`, restore upstream files whose diff is whitespace-only with `git checkout origin/main -- <file>` before committing.
- **Validation artifacts** go under `.docs/<topic>-ui-validation/<date>/{scripts,evidence,build}` (ignored by git) with a README; consolidate throwaway probes into one named script and delete the rest.

## Iteration Principles

Every rule below has a gate that turns red when it is broken; the gate, not this text, is what holds.

1. **Register before building.** A new capability starts as an entry in `config/fork-features.jsonc` plus `docs/issue/<feature>/` with a `journal.md` and a `requirements/*.md` that lists its `REQ-<n>` goals (task-leader contract). Gate: `pnpm check:fork-features`, `pnpm check:fork-docs`.
2. **One feature, one branch, one worktree.** Cut a branch (any name) from `fork/integration`, work in its own worktree, merge back by PR. Gate: the feature's `*-worktree-scope` policy rejects a working tree that edits two features.
3. **New code lives in feature-owned paths; upstream files change only at registered seams; upstream modules a feature imports are listed in its `dependsOn`.** Gate: `fork-integration-scope` and the `check:fork-features` import audit.
4. **Definition of done** for any slice: `pnpm tc`, the feature's registered `checks`, the three localization gates, `pnpm check:architecture-policies`, `pnpm check:fork-features`, `pnpm check:fork-docs` are green; the journal gains a development record with 本轮目标 / 完成内容 / 代码或文档变更 / 验证证据 / 未解决问题 / 下一步; real-app evidence sits under `.docs/<topic>-ui-validation/<date>/`. Gate: the same commands run in PR checks and in the weekly sync.
5. **Goals are facts, not aspirations.** A `REQ-<n>` marked 已实现 must be referenced by a test-case document; journal status uses the task-leader vocabulary (clarifying / designing / implementing / testing / done / blocked); `docs/issue/README.md` is generated (`pnpm generate:issue-index`), never edited by hand. Gate: `pnpm check:fork-docs`.
6. **Every new fork change starts as a GitHub issue on `Fartown/orca`; its PR links it with `Fixes #<issue>`** (`Refs` does not count), and the issue number goes into the requirement journal's `external_ids`. Gate: `.github/workflows/fork-pr-linked-issue.yml` fails a PR to `fork/integration` whose description links no existing issue.
7. **Never** delete or stub a registered feature to make something pass, run a repository-wide formatter and commit the churn, quit the user's running app without asking, or bundle several features into one commit.
8. **Upstream comes in only through `pnpm sync:upstream` or the weekly workflow.** Read the seam-and-dependency report it prints before merging; on conflicts keep every registered feature, commit the merge, re-run the script; a seam that moved to a new upstream file is registered, not dropped.

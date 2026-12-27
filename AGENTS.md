# Never steal focus

- Run tests and agent-launched apps with `ORCA_BACKGROUND_LAUNCH=1`. Never show, focus or activate windows on the user's desktop; use CDP screenshots of hidden renderers.

# Checks

CI runs everything on every push, and this machine is shared with other agents. Local checks only catch what you'd be embarrassed to push.

- Run `pnpm check:changed` once, right before pushing. Never `--no-verify`.
- While iterating, run only what you touched: `pnpm test <file> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `oxlint`/`oxfmt` on your files. Never run the full suite or tests for code you didn't change. That's CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- If a check fails, fix the cause before re-running. If it fails twice, stop and report.
- **Never run raw `tsc`** (`tsc`, `npx tsc`, `node_modules/.bin/tsc`, `pnpm exec tsc`). Use `pnpm tc:node|tc:web|tc:cli` (or `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=...` when avoiding `pnpm`), which runs incremental `bun check`.
- **Never run raw `vitest`** (`npx vitest`, `node_modules/.bin/vitest`, `node node_modules/vitest/vitest.mjs`, `pnpm exec vitest`): it silently runs on Node. Use `pnpm test <file>` (or `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts <file>` when avoiding `pnpm`), which uses the pinned Bun and the transform cache.

# Architecture

[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) maps the processes, what each owns, and where new code goes.

# Repo Rules

- **Do not add tests by default, including for bug fixes.** Prove the change by running it (app via CDP screenshot, CLI, script).
  - Write one only if you can name the data loss, security hole, race, wire/parser break or cross-platform path bug it catches. Can't name it? Don't write it.
  - Add a case to the existing test that owns the behavior before creating a file. Call real code with minimal mocks, hardcode expectations, and make sure it fails if the fix is reverted.
  - Never create a `.test.tsx`. Never test UI, wiring/IPC glue, mock calls, copy, constants or timing. Critical user flows go in `tests/e2e/golden-journeys`.
  - Delete low-value tests you touch instead of updating them. Read the [checklist](./docs/agents-md-refs/test-antipatterns.md) before adding any test; [perf contracts](./docs/agents-md-refs/test-antipatterns.md#perf-contracts) go only in `*.performance.test.*`.

# Renderer store

Use `useAppStoreKey`, `useAppStoreEntry` or `useAppStoreFields` from `@/store/use-app-store-keys` for reactive reads and `appStoreActions` for commands. See [store guidance](src/renderer/src/store/AGENTS.md) when editing a store reader or writer, including in components.

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `ORCA_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use Playwright CDP for rendered Orca UI checks. Do not use computer-use for Orca UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).
- Screenshots/GIFs: dev build with seeded data, fixtures or mockups only; never real data.

# Code Style

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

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

Every fork feature must also work when the workspace, files or services live on an SSH host. Requirements, design, test cases and real-app validation each cover that case, and the design names the machine that owns every file, `127.0.0.1` port, environment variable, config and service it touches ([rule 7](./docs/reference/fork-maintenance.md#6-日常规则)).

- The execution host owns everything that touches execution, and loss of contact is never evidence of process death. The verdict vocabulary is `live` / `unverifiable` / `exited`, with no synonyms.
- A feature never reconnects to, retries or reads a host that is out of contact; it follows the shared connection layer. Before reading anything from a host, read [remote host reads](./docs/reference/fork-maintenance.md#7-读取远程主机).
- Validate the SSH path yourself; never ask the user to do it ([how](./docs/reference/ssh-real-app-validation.md)).

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).

# Fork Maintenance

This checkout is the `Fartown/orca` fork of `stablyai/orca`. The full rules, including syncing upstream, are in [`docs/reference/fork-maintenance.md`](./docs/reference/fork-maintenance.md).

1. **Start from an issue** on `Fartown/orca`. The PR description says `Fixes #<issue>` (`Refs` does not count), and the requirement journal's `external_ids` records the number.
2. **Register before building.** [`config/fork-features.jsonc`](./config/fork-features.jsonc) lists every fork feature; read it before touching anything it lists. A new capability gets an entry there plus `docs/issue/<feature>/` with a `journal.md` and a `requirements/*.md` written from the `task-leader` skill's template: goals go in its 功能清单 table, never `REQ-<n>` numbering (only documents created before 2026-12-24 keep theirs).
3. **One feature, one branch, one worktree.** Branch from `fork/integration` (any name) and merge back by PR. Title it `type(feature-id): …`; integration release notes show it to users. Never commit to `main`, the upstream mirror.
4. **New code goes under a feature-owned path** (`src/main/<feature>/`, `src/shared/<feature>/`, `src/renderer/src/<feature>/`, `src/renderer/src/components/<feature>/`). Change an upstream file only at a registration point, listed in the feature's `seams` and in the `fork-integration-scope` allowlist in `config/architecture-policies.jsonc`. List the upstream modules a feature imports in its `dependsOn`.
5. **Never delete, stub out or "simplify away" a registered feature** to make a merge, a refactor or a test pass. Removing one is a decision: change the registry and policy, record it in the journal, then delete code.
6. **Before pushing,** run `pnpm check:changed --base=origin/fork/integration` (without `--base` it reports the whole fork against upstream), then `pnpm check:architecture-policies`, `pnpm check:fork-features`, `pnpm check:fork-docs` and the `checks` registered for the feature you changed. `check:changed` does not include those, and PR CI does not run the registered `checks`.
7. **Goals are facts, not aspirations.** Each slice adds a journal development record: 本轮目标 / 完成内容 / 代码或文档变更 / 验证证据 / 未解决问题 / 下一步. Once the journal is testing or done, a test-case document must name every 功能清单 row (in older documents, every `REQ-<n>` marked 已实现). Regenerate `docs/issue/README.md` with `pnpm generate:issue-index`; never edit it by hand.
8. **Validation artifacts** go under `.docs/<topic>-ui-validation/<date>/{scripts,evidence,build}` (ignored by git) with a README; consolidate throwaway probes into one named script and delete the rest.
9. **Upstream comes in only through** `pnpm sync:upstream` or the weekly workflow. Read [how to sync](./docs/reference/fork-maintenance.md#5-同步上游) first.
10. Don't commit whitespace-only changes to upstream files, and don't quit the user's running app without asking.

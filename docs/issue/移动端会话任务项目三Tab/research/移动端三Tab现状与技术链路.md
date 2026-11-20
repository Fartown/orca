---
title: '移动端三 Tab 现状与技术链路'
document_type: research
status: ready
created: 2026-11-20
updated: 2026-11-20
---

# 移动端三 Tab 现状与技术链路

本文调研会话 Tab、任务 Tab、项目 Tab 要用到的现有数据与界面，作为技术方案的输入。行号以 `feat/mobile-work-tabs` 切出时（`e723de1bfd`）为准。

## 1. 页面形态：原生首页与网页主机页

- 移动端首页是原生页面：`mobile/app/index.tsx` → `mobile/src/home/MobileHomeScreen.tsx`。
- 主机下的页面（会话、本地任务、账户、会话历史等）在原生端由 `MobileWebShellScreen` 打开：WebView 加载该主机电脑端提供的网页包（`out/mobile-web`，由 `config/scripts/build-mobile-web-app-bundle.mjs` 构建）。例如 `mobile/app/h/[hostId]/local-tasks.tsx` 挂壳，`local-tasks.web.tsx` 是网页里的同一路由，渲染 `MobileLocalTasksScreen`。
- 结论：会话 Tab 要跨主机聚合，只能做成原生；任务 Tab 承载现有本地任务网页；本地任务网页里的改动（任务卡片列会话、页头返回可选）随电脑端发布，手机端不升级也会生效，电脑端不升级则看不到（REQ-009）。

## 2. 首页如何连接多台主机、何时读取

- `mobile/src/home/use-mobile-home-data.ts` → `useMobileHomeData()`：主机来自 `loadHostCatalog()`，`connectedHosts` 是连接状态为 `connected` 的主机。
- `mobile/src/home/use-mobile-home-host-connections.ts` → `useMobileHomeHostConnections()`：`useAllHostClients(hostIds, …)` 取各主机客户端，连接与重连归共享传输层。
- 每台主机 `wireMobileHomeHostSubscriptions()`：
  - 在线时订阅 `runtime.clientEvents.subscribe`，收到 `sidebarInputsChanged` / `worktreesChanged` / `reposChanged` 再读，最多每 3 秒一次，且只在首页获得焦点时；
  - 每次从别的状态进入 `connected`，`createHostConnectRefetchGate()` 触发一次读取；
  - 断开时退订并清掉该主机的智能体状态；
  - 首页获得焦点时，对在线主机重读。
- 这满足 `AGENTS.md`「Remote Host Reads」：不定时、不重试，重新在线才触发下一次读取。

## 3. 开着的会话：`worktree.ps`

- 方法：`worktree.ps`（`src/main/runtime/rpc/methods/worktree-catalog-methods.ts`）。返回 `RuntimeWorktreePsResult { worktrees: RuntimeWorktreePsSummary[]; totalCount; truncated }`，每个工作区带 `agents: RuntimeWorktreeAgentRow[]`（`src/shared/runtime-worktree-contracts.ts`）。
- `RuntimeWorktreeAgentRow` 关键字段：`paneKey`、`parentPaneKey`、`state`（working / blocked / waiting / done）、`agentType`、`prompt`、`conversationName`（桌面紧凑行打头的会话名）、`lastAssistantMessage`、`interrupted`、`stateStartedAt`、`updatedAt`、`hasLivePty`。
- 是请求—应答读取；主机通过 `runtime.clientEvents.subscribe` 推变更通知，客户端收到再读。
- 移动端已有读取：`mobile/src/worktree/worktree-catalog-snapshot-client.ts`（`WorktreeCatalogSnapshotClient.read`，支持快照增量）、`mobile/src/worktree/home-host-worktree-fetch.ts`（`fetchHomeHostWorktreeInfo`）。
- 缺口：首页把读到的结果归纳成 `HostWorktreeInfo`（计数、最近工作区、注意项），丢掉了 `agents[]`；`worktree.ps` 只列开着的面板，关掉的会话不在里面。

## 4. 打开某个会话

- `mobile/src/session/use-open-mobile-session.ts` → `useOpenMobileSession()(params)`，`MobileSessionRouteParams = { hostId, worktreeId, paneKey?, name?, executionHost? }`（`mobile/src/session/mobile-session-route.ts`）。
- 会话页拿到 `paneKey` 后选中对应标签（`session/use-notification-pane-navigation.ts`），通知点击走同一条路径。
- `worktree.ps` 的 `agents[].paneKey` 可直接传入。

## 5. 会话与任务的对应：本地任务关联

- 首页的本地任务卡片按主机读取：`mobile/src/local-tasks/use-local-task-home-hosts.ts`（只读在线主机，焦点或上线时读一次），`local-task-home-attention.ts`（`localTasks.status`、`localTasks.attention.get`、`localTasks.tasks.list`、`localTasks.projects.list`）。
- 关联：`localTasks.links.list` → `LocalTaskLinks { workspaces; sessions: LocalTaskSessionLink[] }`（`src/shared/local-tasks/local-task-link-types.ts`）。`LocalTaskSessionLink` 关键字段：`taskId`、`hostId`、`worktreeId`、`surface`、`tabId`、`paneKey`、`sessionId`、`agent`、`executionOrigin?`、`openedAt`。
- 进展：`localTasks.attention.get` → `LocalTaskProgressSnapshot { sessions: { taskSessionId, state, lastMessage, stateSince, unread }[]; items: LocalTaskAttentionItem[] }`。
- 变更推送：`localTasks.subscribeChanges`（links / tasks / attention），移动端 `local-tasks-change-feed.ts`。
- 关联的主键是 `paneKey`，与同一主机 `worktree.ps` 的 `RuntimeWorktreeAgentRow.paneKey` 相同；聊天会话用 `sessionId` 推出面板键；未认领的终端关联只有 `tabId`。移动端已有同样的对应逻辑：`use-local-task-session-strip.ts` → `localTaskSessionForTab`，`local-task-work-navigation.ts` → `localTaskSessionPaneKey`。
- `executionOrigin` 不为空的关联属于另一个 Orca，状态为 `unverifiable`，打开要走 `resolveExecutionOrigin`。
- 缺口：没有一个接口直接给「会话 → 任务名」，需要每个任务库读 `links.list` + `tasks.list`（+ `attention.get`）后在手机上与 `worktree.ps` 对应。本地任务页里的会话（`localTaskSessionViews`）只有关联、状态和最近一句，没有会话标题；会话标题要从 `worktree.ps` 的 `conversationName` 按 `paneKey` 取。

## 6. 历史会话：`aiVault.listSessions`

- 参数（`src/shared/rpc-contract/ai-vault-params.ts`）：`limit`（最大 2000，默认 1000）、`force`、`afterFingerprint`、`scopePaths`（空 = 该主机全部目录）、`executionHostId`。结果 `AiVaultListResult { sessions, issues, scannedAt, fingerprint?, unchanged? }`。
- 按 `updatedAt ?? modifiedAt` 倒序；没有游标或偏移，只有 `limit`；主机缓存约 15 秒。
- `AiVaultSession` 关键字段：`id`、`agent`、`title`、`cwd`、`branch`、`updatedAt`、`messageCount`、`previewMessages`、`structuredSession?`。最近一句取 `previewMessages` 里最后一条助手消息。
- 移动端现有读取与恢复绑定在单个主机、单个工作区（`use-mobile-agent-history-state.ts`，`MobileAgentSessionHistoryPanel.tsx`），需要能力 `MOBILE_AI_VAULT_CAPABILITY`；恢复要求同一主机上有一个活的工作区（`resolveMobileAiVaultSessionResumeTarget`），否则提示先打开工作区。
- 缺口：没有不依赖工作区的整机历史读取；分页要在手机上对合并结果做。

## 7. 右上角入口

- 账户：`mobile/src/accounts/mobile-accounts-route.ts` → `mobileAccountsRouteTarget(hostId)`，用 `useOpenHostStackRoute()` 打开；路由本身是网页壳页面。
- 新建：`mobile/src/new-workspace/new-workspace-overlay-route.ts` → `newWorkspaceOverlayHref(hostIds)`，首页底部按钮已在用，多主机时浮层先选主机。

## 8. 根页面改成 Tab 与网页壳嵌入

- 根导航：`mobile/app/_layout.tsx` 是一个 Stack，`index` 无头部。指向 `'/'` 的调用（`host-route-exit.ts` 的 `dismissTo('/')`、`NativeScreenRecovery` / `pair.tsx` / `pair-confirm.tsx` 的 `replace('/')`、通知凭据恢复的 `push('/')`、`ProtocolBlockScreen` 的「返回主机列表」）都只针对 `index` 路由；Tab 作为 `index` 内的本地状态不影响它们，`replace` 会回到默认 Tab，`dismissTo` 保留当前 Tab。
- 仓库里没有用到 Tab 导航，也没有现成的底部 Tab 栏；`@react-navigation/bottom-tabs` 只是 expo-router 的间接依赖。唯一的底部栏是 `MobileHomeBottomBar`（新建工作区 / 配对），它负责底部安全区。
- 网页壳可以挂在首页之外：`NewWorkspaceOverlay` 已这样做，并自己补上 `HostProtocolGate`（带 `blocked`）。要注意：
  - 没有 `HostProtocolGate` 时 `useHostProtocolGates()` 会抛错；
  - 安卓返回键：页面声明接管返回时，壳只看 `navigation.isFocused()`，首页在 Tab 隐藏时仍算聚焦，会把返回键交给看不见的页面；
  - 页面里的「返回」最终走 `popShellStack`，在根页面无可弹出时只记 `navigate-back-refused`，按钮无效但不出错；
  - 每次挂载都要读清单、检查网页包缓存、建 WebView、握手，应首次进入才挂载并隐藏保活；
  - 键盘高度是原始值，Tab 栏在网页下方时应在键盘弹出时隐藏 Tab 栏。
- 首页打开本地任务的主机选择：`MobileHomeLocalTasksCard` 用 `useConnectedHostPicker`，一台直接打开，多台弹 `PickerModal`；有「需要你」的库优先（`homeEntryTarget`）。页面内只能在同一台已配对电脑的库之间切换（自身与其转接的服务器），换另一台已配对电脑要换 `hostId`、重建网页壳。
- 网页包只收录 `mobile/app/h` 下的路由，`app/index.tsx` 只在原生端。`local-task-card.tsx` 同时被原生首页卡片引用，所以它的导出在原生端随 App 发布、在任务网页里随电脑端发布。
- 壳向页面传上下文：路由参数最合适（页面首帧前恢复 URL，`useLocalSearchParams` 可读；旧页面忽略未知参数）；`localTasksRouteParams` 目前会丢掉新参数，需要放行。
- 宽屏：首页没有分栏形态，只把内容居中到 720；分栏侧栏只在 `/h` 下，与底部 Tab 栏不冲突。
- 相关测试：根栈模型测试（`host-stack-navigation.test.ts` 等）不受影响；首页分区与本地任务卡片测试（`MobileHomeTasksAndAutomations.test.tsx`、`MobileHomeLocalTasksCard.test.tsx`）；网页壳返回相关测试（`use-shell-page-back.test.tsx`）在改 `inactive` 时要补。

---
title: '移动端三 Tab 技术方案'
document_type: solution
status: draft
created: 2026-11-20
updated: 2026-11-20
---

# 移动端三 Tab 技术方案

需求见 [requirements/移动端会话任务项目三Tab.md](../requirements/移动端会话任务项目三Tab.md)，现状见 [research/移动端三Tab现状与技术链路.md](../research/移动端三Tab现状与技术链路.md)。

## 1. 总体结构

```mermaid
flowchart TB
  index["mobile/app/index.tsx（接缝）"] --> tabs["MobileWorkTabsScreen<br/>mobile/src/mobile-work-tabs/"]
  tabs --> sessions["会话 Tab（原生）<br/>跨主机聚合"]
  tabs --> tasks["任务 Tab<br/>HostProtocolGate + MobileWebShellScreen<br/>/h/{host}/local-tasks?embedded=tab"]
  tabs --> projects["项目 Tab<br/>MobileHomeScreen（隐藏底部新建按钮）"]
  sessions --> ps["各主机 worktree.ps<br/>开着的会话"]
  sessions --> lt["各主机本地任务<br/>links.list / tasks.list / attention.get"]
  sessions --> vault["各主机 aiVault.listSessions<br/>历史会话"]
  tasks --> page["电脑端提供的本地任务网页<br/>任务卡片列出会话（WorktreeAgentList）"]
```

- 新代码全部放在 `mobile/src/mobile-work-tabs/`；对上游与本地任务文件只开登记过的接缝。
- 没有任何已配对主机时（首次使用），根页面仍渲染原首页（配对引导），不显示 Tab。

## 2. 哪台机器拥有什么

| 对象                                                          | 所在机器                                                                                                                                                              | 说明                                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Tab 容器、会话 Tab、底部 Tab 栏                               | 手机（原生 App）                                                                                                                                                      | 随 App 发布                                                                        |
| 本地任务网页（任务 Tab 内容、任务卡片会话列表、页头返回可选） | 运行 Orca 的电脑（网页包由电脑端提供）                                                                                                                                | 随电脑端发布；电脑端旧时任务 Tab 显示旧页面                                        |
| 开着的会话、会话状态                                          | 工作区所在机器上报：电脑本机的经电脑 `worktree.ps`；SSH 工作区由 SSH 主机上的托管运行时上报，电脑经 `mobileRelay.hosts.list` / `mobileRelay.hosts.worktrees` 转给手机 | 手机只连电脑；只读电脑报告为在线（`available`/`local` 且 `relay=ready`）的转发主机 |
| 本地任务库、会话关联                                          | 已配对电脑（及其转接的服务器库）                                                                                                                                      | 手机经 `localTasks.*` 读取                                                         |
| 历史会话                                                      | 已配对电脑扫描本机                                                                                                                                                    | `aiVault.listSessions`                                                             |

手机不新开端口、不新增环境变量或配置文件；只读连接状态为 `connected` 的主机。

## 3. Tab 容器（REQ-001、REQ-007）

- `mobile/app/index.tsx` 改为渲染 `MobileWorkTabsScreen`（接缝）。Tab 是该页面内的本地状态，不新增路由：`'/'` 的 `replace` / `dismissTo` / 通知跳转都仍指向同一页面（调研 §1）。冷启动默认会话 Tab；从主机页返回时保留当前 Tab。
- 底部 Tab 栏 `MobileWorkTabBar`：仓库里没有现成的，新写；图标 lucide、色值字号取 `mobile-theme`；占用底部安全区；键盘弹出时隐藏（避免网页页面多留出 Tab 栏高度）。
- 三个 Tab 首次切到时才挂载，之后隐藏保活（保留滚动位置与分段，任务 Tab 避免反复加载网页）。
- 项目 Tab：`MobileHomeScreen` 新增可选属性 `embeddedInTabs`（接缝），为真时不渲染 `MobileHomeBottomBar`，底部安全区交给 Tab 栏。其余原样。

## 4. 会话 Tab（REQ-002、REQ-003、REQ-004、REQ-008）

### 4.1 读取

每台在线主机一个读取单元，触发条件与首页一致：进入在线时读一次（`createHostConnectRefetchGate`）、`runtime.clientEvents` 的工作区变更通知（节流 3 秒，仅 Tab 可见时）、页面重新获得焦点。断开即停止并保留已读结果，标为离线。

1. 开着的会话：`WorktreeCatalogSnapshotClient.read`（复用快照增量），展开每个工作区的 `agents[]`，一面板一条，带上工作区 `worktreeId`、仓库名与主机。
2. 本地任务：复用 `createLocalTasksApi` 读 `links()`、`tasks()`、`progress()`；能力不支持时跳过（会话照常显示为「未关联任务」）。用现有 `localTaskSessionPaneKey` 把关联对应到面板键；聊天会话用 `sessionId`；未认领的终端关联只在同一标签只有一个面板时按 `tabId` 对应。
3. 历史会话：`aiVault.listSessions`（不带 `scopePaths` = 全机），初始 `limit` 60，加载更多时按需加大（上限 2000）；需要能力 `MOBILE_AI_VAULT_CAPABILITY`，旧电脑端没有则不显示历史。与开着的会话按会话记录文件去重（`agents[].transcriptPath` 与 `AiVaultSession.filePath`）。

### 4.2 归类、排序、分页

- 状态用现有 `agentDotState(row, now)`；关联到任务且在等待时，用本地任务的等待类型（等你回答 / 等你批准 / 被卡住）。
- 运行中：working、monitoring；等我处理：waiting、blocked、本地任务等待项；已结束：done、idle、interrupted、failed，以及历史会话；无法确认（unverifiable、unconfirmed）只进全部。
- 时间：开着的会话取 `agentRowTimeAt(row)`（进入当前状态的时间，即最后一次结束或开始），历史取 `updatedAt`；倒序。
- 分页在手机上对合并结果切片：一屏 10 条，滑到底追加 10 条；历史不足时再以更大的 `limit` 读一次。
- 已结束按「今天 / 昨天 / 本周 / 更早」分段。

### 4.3 卡片

- 组件 `WorkSessionCard`（`mobile/src/mobile-work-tabs/`），零件全部来自本地任务：`LocalTaskCardButton`、`localTaskCardStyles`、`LOCAL_TASK_SESSION_DOT`、`localTasksCopy()` 的状态词与 `formatLocalTaskAgo`、`localTaskSessionSummary`、`AgentStateDot`、`formatAgentTypeLabel`。卡片内文字样式由 `local-task-card.tsx` 导出同一份（接缝），不复制数值。
- 标题：任务图标（`ClipboardList`，同 `LocalTaskSessionCard`）+ 任务名；未关联用会话标题（`conversationName`，否则 `prompt`；历史用 `title`）。
- 状态行：状态点 + 状态词 · 会话标题 · 智能体 · 主机（≥2 台或断开时）。
- 最近一句：开着的会话 `lastAssistantMessage`，历史取 `previewMessages` 最后一条助手消息。
- 等我处理的按钮：打开完整会话（`useOpenMobileSession`，带 `paneKey`）、稍后提醒（仅关联任务的等待项，复用 `localTasks` 稍后提醒接口与现有选项）。速览见 §8 Q-1。
- 点卡片：开着的会话进会话页并定位面板；历史会话走现有恢复流程（`resolveMobileAiVaultSessionResumeTarget` → 结构化会话直接打开或终端恢复）；恢复条件不满足时沿用现有提示。

### 4.4 右上角入口

- 新建会话：`router.push(newWorkspaceOverlayHref(connectedHostIds))`。
- 账户：`useConnectedHostPicker(connectedHosts)` 选主机（一台时直接执行），`useOpenHostStackRoute()(hostId, mobileAccountsRouteTarget(hostId))`。
- 角标：等我处理条数。

## 5. 任务 Tab（REQ-005、REQ-009）

- 原生侧：参照 `NewWorkspaceOverlay` 在首页外挂网页壳的做法，`HostProtocolGate`（带 `blocked`，不走「返回主机列表」）包住 `MobileWebShellScreen`，路由 `/h/{hostId}/local-tasks`，参数加 `embedded=tab`。
- 选主机：一台在线电脑时直接用；多台时沿用首页本地任务卡片的选择逻辑（有「需要你」的库优先），首次进入用现有 `PickerModal` 选并记住；在任务 Tab 已激活时再点一次「任务」重新选择（D-002）。
- 网页侧（本地任务接缝）：`localTasksRouteParams` 放行 `embedded`；`MobileLocalTasksScreen` 读到 `embedded=tab` 时不传 `onExit`；`LocalTasksLibraryHeader` 的 `onExit` 改为可选，未传时不渲染「返回」（保留左侧占位，标题仍居中）。旧电脑端忽略该参数，「返回」点了不起作用（壳拒绝弹栈，只记日志），不报错。
- 安卓返回键：网页壳只在 `navigation.isFocused()` 时接管返回；首页在 Tab 隐藏时仍算聚焦，所以给 `MobileWebShellScreen` 加可选属性 `inactive`（接缝），为真时不接管返回键、不处理折叠屏位置。

## 6. 任务卡片列出会话（REQ-006）

- 网页侧本地任务页读取任务库所在电脑的 `worktree.ps`（复用 `WorktreeCatalogSnapshotClient`，与本页已有的工作区读取共用一个客户端），按 `paneKey` 建立面板 → 智能体行的索引；只在库所在主机在线时读，变更通知沿用本页现有订阅。
- `localTaskCardFacts` 增加 `sessionRows: RuntimeWorktreeAgentRow[]`：取 `localTaskSessionViews` 的每条会话，有活面板用其智能体行（只保留标题，`lastAssistantMessage` 置空）；面板已不在时用关联与进展合成一行（状态来自进展快照，标题为空时显示智能体名）。
- `LocalTaskCard`（接缝）在有 `sessionRows` 时渲染 `WorktreeAgentList fullList`，替代 `LocalTaskCardFoot`；无会话时保持原样。

## 7. 接缝清单

| 文件                                                                                  | 改动                                         | 所属        |
| ------------------------------------------------------------------------------------- | -------------------------------------------- | ----------- |
| `mobile/app/index.tsx`                                                                | 渲染 `MobileWorkTabsScreen`                  | 上游        |
| `mobile/src/home/MobileHomeScreen.tsx`                                                | `embeddedInTabs` 时不渲染底部新建按钮        | 上游        |
| `mobile/src/mobile-web-shell/MobileWebShellScreen.tsx`（及 `use-shell-page-back.ts`） | 可选 `inactive`                              | 上游        |
| `mobile/src/local-tasks/local-tasks-route.ts`                                         | 放行 `embedded`                              | local-tasks |
| `mobile/src/local-tasks/MobileLocalTasksScreen.tsx`                                   | `embedded=tab` 时不传 `onExit`               | local-tasks |
| `mobile/src/local-tasks/local-tasks-library-header.tsx`                               | `onExit` 可选                                | local-tasks |
| `mobile/src/local-tasks/local-task-card.tsx`                                          | 导出卡片文字样式；`LocalTaskCard` 渲染会话行 | local-tasks |
| `mobile/src/local-tasks/local-task-card-facts.ts` 与本页数据                          | `sessionRows`                                | local-tasks |

本地任务文件同时登记在 `local-tasks` 与 `mobile-work-tabs` 两个范围规则的允许路径里（D-001）。

## 8. 待确认

- Q-1 速览：本地任务网页里的「速览」打开的是网页内抽屉；原生会话 Tab 是否有可复用的原生速览，实现时核对 `local-task-preview-drawer.tsx` 能否在原生端用；不能则原生卡片只放「打开完整会话 / 稍后提醒」，在开发记录里说明。
- Q-2 电脑转发的运行时服务器（SSH 工作区的托管运行时即属此类）上的会话：真机验收（2026-11-20）证明 SSH 工作区走这条路，原定「第一版不纳入」不成立，已改为纳入。复用主机页的 `relayHostsFeed` 与 `ServerRowSnapshots` 读取，只读电脑报告为在线的服务器；失联的服务器保留上次的会话、置灰、不计入分段；点开带 `executionHost`。这些服务器上的历史会话（aiVault）仍不读，记为后续。

## 9. 分片与验证

1. Tab 容器 + Tab 栏 + 项目 Tab 接缝。单测：Tab 切换保活、无主机时不显示 Tab、项目 Tab 不渲染底部按钮。
2. 会话 Tab：读取单元、归类排序分页、卡片、右上角入口。单测：归类与排序、关联对应（paneKey / sessionId / tabId）、去重、分页、离线主机不发请求。
3. 任务 Tab：网页壳嵌入、`embedded` 参数、页头返回可选、`inactive` 返回键。
4. 任务卡片会话列表。

- 每片：`pnpm tc`、移动端测试与类型检查、`check:fork-features`、`check:fork-docs`、`check:architecture-policies`；真机验证（本机工作区与 SSH 工作区各一）证据放 `.docs/mobile-work-tabs-ui-validation/<日期>/`。

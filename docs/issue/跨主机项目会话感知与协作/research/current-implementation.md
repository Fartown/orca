---
title: '跨主机项目会话感知与协作 当前实现调研'
document_type: codebase-research
status: ready
created: 2026-11-28
updated: 2026-11-28
---

# 跨主机项目会话感知与协作 当前实现调研

> 本文档只记录基于当前仓库源码（`fork/integration`）核实的现状事实、代码 Review 发现的约束与缺陷、有证据支撑的推断、未知项及现有同类扩展触点，不包含改造方案或技术选型。

## 1. 调研目标与范围

- 调研对象：Orca 的多主机项目归并机制、跨主机工作区/会话查询接口（CLI 与 RPC）、以及跨主机 Agent 通信通道（Peer Mail / Orchestration Federation / Mobile Desktop Relay）。
- 调研目的：核实「一个同名项目下存在多个主机时 Orca 暴露了什么信息」「Agent 能否通过 CLI 感知当前项目跨主机进行中的会话」「跨主机 Agent（例如 Mac-Mini 上会话 A 与 Dbox 上会话 B）目前是否支持通信及边界何在」。
- 关联需求：`REQ-001`、`REQ-002`、`REQ-003`、`REQ-004`（见 [requirements/跨主机项目会话感知与协作.md](../requirements/跨主机项目会话感知与协作.md)）。
- In Scope：
  - `src/shared/project/`、`src/shared/sidebar-list/`、`src/shared/sidebar-project-merge/`（项目归并与侧栏同名合并）
  - `src/main/runtime/sidebar-inputs/`、`src/main/runtime/workspaces/process-listing/`、`src/main/runtime/terminal/query/`（会话与工作区聚合）
  - `src/cli/hosts/`、`src/cli/projects/`、`src/cli/workspaces/`（CLI 暴露入口）
  - `src/main/runtime/orchestration/federation/peer-mail/`、`src/main/runtime/rpc/methods/orchestration/`、`src/main/runtime/mobile-desktop-relay/`（跨主机通信与中继）
  - `docs/issue/本地任务管理/solutions/跨主机会话关联.md`（仓库既有跨主机会话能力参考）
- Out of Scope：前端 UI 渲染细节、移动端 UI 展示层、Cloud Relay 云端服务端实现。

## 2. 结论先行

1. **多主机项目归并存在两层分裂语义**：
   - 原生底层按 `projectId`（优先 `github:<owner>/<repo>`，其次 `git:<canonicalKey>`，兜底单机 `repo:<repoId>`）跨主机归并同一仓库；
   - Fork 特性 `sidebar-project-merge` 在侧栏展示层额外支持「同名项目合并」（`sidebar-name:<label>`），但**不改写底层 `projectId`，也没有 CLI 接口按合并后的同名项目查询**。
2. **CLI 跨主机发现存在三个实证缺陷**：
   - 唯一内置跨配对服务器扇出的 CLI 是 `orca worktree ps --since <age>`，但它只扇出 `worktree.ps` 返回的 `hostScope.omittedHostIds`，而服务端 `listKnownExecutionHostIds()` **未读取 `orca-environments.json`**，导致未在本地 store 留下 session partition 的新配对服务器被**静默漏掉**；
   - `worktree ps --since` 明确跳过了 `annotatePsRows`，远端行只覆写 `hostId: runtime:<uuid>`，缺失可直接用于发信/读终端的 `environmentName`、`--on` 与 `--environment` selector；
   - `RuntimeWorktreePsSummary` 仅含本机 `repoId` 和字符串 `repo`，不含 `projectId`，且 `worktree ps` / `agent list` 均不支持 `--project` 过滤。
3. **主进程已具备热缓存跨主机目录与未裁剪会话行，但未向 CLI 暴露项目级查询**：
   - 桌面主进程 `PairedServerRowsProducer` 已通过 `rows()` 缓存每台配对主机的完整 `worktree.ps` 行（含 `agents[].address`、`orcaSessionId`、`prompt`、`lastAssistantMessage`），通过 `catalogs()` 缓存各主机的 `repos`/`projects`/`projectHostSetups`/`projectGroups`；注意其对外投影 `pairedServerRowsSnapshot()` 会压缩 `agents` 并丢弃 `address`。
4. **跨主机 Agent 通信已经实现（Peer Mail），但受单向拨号拓扑限制**：
   - 发起方主机（持有对方配对凭据）可通过 `orca orchestration send --on <server> --to <term_...|orca_session_id:...|bot:name>` 主动建联，接收方无需反向配对即可用 `orca orchestration reply --id <msg_id>` 经由发起方 `PeerMailRelay` 长轮询完成双向回复；
   - **硬约束**：协议遵循 `server never dials back`，非发起方（如仅被 Mini 配对的 Dbox）无法主动感知或联系 Mini，也无法经由 Mini 向另一台 Dbox 做透明两跳通信。

## 3. 当前功能或机制现状

### 3.1 主机身份与配对模型

- 统一执行主机 ID（`ExecutionHostId`）分为三类：`local`、`ssh:<encodedTargetId>`、`runtime:<encodedEnvironmentId>`（`src/shared/execution-host/execution-host.ts`）。
- 已配对远端服务器持久化在本机 `userData/orca-environments.json`（`KnownRuntimeEnvironment`，含 WebSocket 端点、`deviceToken`、`publicKeyB64`、可选 `sshAccess` 隧道或 `orcadDeployment`）。
- `ssh:<id>` 由当前桌面 Orca Runtime 直接管理；`runtime:<envId>` 为独立远端 Orca Runtime（`orcad` / `orca serve`）。
- Headless `orcad` 同样挂载了 `createOrchestrationEnvironmentTransport()`（`src/main/orcad/host-runtime/orcad-paired-environment-options.ts:21-22`），只要本机 `orca-environments.json` 配对了目标且网络/SSH 隧道可达，也可主动发起跨主机调用。

### 3.2 现有 CLI 暴露情况

- `orca host list --json`（`src/cli/hosts/environment.ts:70-106`）：列出 `local`、`ssh:*`（来自本机 runtime）和本机 `orca-environments.json` 中的 `environment`（输出 `--environment <name>`）。
- `orca project list --json`（`src/cli/projects/project.ts:116-119`）：仅查单个 runtime 的 `project.list`。
- `orca project setups [--project <id>] [--host <host>] --json`（`src/cli/projects/project.ts:120-135`）：查单个 runtime 的 `projectHostSetup.list`；传 `--host runtime:<envId>` 会路由到指定远端 server，但无单条命令聚合全部配对主机。
- `orca worktree ps [--since <age>] [--limit <n>] [--agent-wait] [--json]`（`src/cli/workspaces/worktree-ps.ts:23-53`）：
  - 不带 `--since`：只查单台 runtime，在 `hostScope.omittedHostSelectors` 提示未覆盖的配对主机；
  - 带 `--since`：经 `readWorktreePsAcrossServers`（`src/cli/workspaces/worktree-ps-fleet.ts:48-92`）并发拨号 `omittedHostIds` 中的远端服务器并合并。
- `orca agent list / read`、`orca terminal list / show / read`：均只查单台 runtime，跨主机需调用方显式传 `--environment <name>`。
- `orca orchestration send --on <server> --to <handle>` / `orca orchestration reply --id <msg_id>`：支持单向建联后的跨主机双向 Peer Mail。

## 4. 仓库与模块职责

| 仓库或模块                                                                      | 职责                                                                                                                        | 证据              |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `src/shared/project/host-setup/project-host-setup-projection.ts`                | 计算跨主机项目身份键 `getProjectIdentityKey`（`github:` / `git:` / `repo:`）与 setup 投影                                   | L110-122          |
| `src/shared/sidebar-list/catalog/sidebar-project-catalog.ts`                    | 将本机与多台 `PairedServerCatalog` 合并为统一项目目录 `MobileProjectSectionCatalog`                                         | L42-79            |
| `src/shared/sidebar-list/catalog/paired-server-catalog.ts`                      | 并发拉取单台配对服务器的 `repo.list` / `projectGroup.list` / `project.list` / `projectHostSetup.list`                       | L43-73            |
| `src/shared/sidebar-list/sections/project-section-grouping.ts`                  | 构建 `ProjectGroupingIndex`（`projectById`、`setupByRepoId`、`surfaceKeysRequiringSetupGroups`、`nameGroups`）              | L106-150          |
| `src/shared/sidebar-project-merge/sidebar-project-name-groups.ts`               | Fork 侧栏同名项目合并（合成 `sidebar-name:<label>`，剔除 `protectedCheckout` 与多容器冲突）                                 | L50-137           |
| `src/main/runtime/sidebar-inputs/workspace-rows/paired-server-rows-producer.ts` | 桌面主进程常驻缓存每台配对服务器的原始 `worktree.ps` 行（`rows`）、目录（`catalog`）与在联状态（`inContact` / `confirmed`） | L32-170, L253-329 |
| `src/main/runtime/workspaces/process-listing/workspace-process-listing.ts`      | 服务端 `worktree.ps` 生成与按 host 分页、`hostScope` 计算                                                                   | L84-155           |
| `src/main/runtime/terminal/query/terminal-list-host-scope.ts`                   | 计算 `listKnownExecutionHostIds()`（本机 + session partitions + repos + folders）                                           | L18-44            |
| `src/cli/workspaces/worktree-ps-fleet.ts`                                       | CLI 侧 `worktree ps --since` 跨配对服务器扇出合并                                                                           | L20-92            |
| `src/main/runtime/rpc/methods/orchestration/messaging/peer-mail-send.ts`        | `orchestration send --on` 校验、打开 `home` peer conversation 并投递                                                        | L25-156           |
| `src/main/runtime/rpc/methods/orchestration/messaging/peer-mail-reply.ts`       | `orchestration reply` 命中 peer mail 时：peer 侧入 `to_home` 队列，home 侧直投远端                                          | L22-107           |
| `src/main/runtime/orchestration/federation/peer-mail/peer-mail-relay.ts`        | home 侧 20s 长轮询拉取 `peerMailPull`、导入本地消息并 `peerMailAck`                                                         | L57-329           |
| `src/main/runtime/rpc/methods/orchestration/federation/peer-mail-methods.ts`    | 远端 `peerMailDeliver` / `peerMailPull` / `peerMailAck` 及 `requireRuntimePairing` 鉴权                                     | L23-231           |
| `src/main/runtime/mobile-desktop-relay/mobile-desktop-relay.ts`                 | 桌面面向手机端的 RPC 转发中继（仅面向 `RelayedPhone`，非主机间通用路由）                                                    | L32-140           |
| `docs/issue/本地任务管理/solutions/跨主机会话关联.md`                           | 已有 Fork 跨主机会话关联：用 `installationId` 作为持久安装身份，不以易变 `runtimeId` 或客户端局部 `environmentId` 持久化    | L19-48            |

## 5. 主技术链路

### 5.1 桌面主进程跨主机目录与会话行缓存链路

1. `PairedServerRowsProducer.attach(hosts)` 订阅配对主机列表、连接态和目录变更事件（`paired-server-rows-producer.ts:50-123`），另有 30s 兜底刷新（`hasDemand()` 为真时触发）。
2. `fetch()` 对每台在联配对服务器并发调用 `worktree.ps`（`limit: SERVER_WORKTREE_LIMIT`）和 `fetchPairedServerCatalog`（`paired-server-rows-producer.ts:289-328`）。
3. 原始完整行写入 `entry.rows`（`MobileRelayServerWorktreeRow[]`，保留完整 `agents`），目录写入 `entry.catalog`（`PairedServerCatalog`）。
4. `readSidebarProjectCatalog(store, pairedServerRows.catalogs())` 将本机与全部配对服务器目录合并，经 `buildProjectGroupingIndex` 生成项目与同名合并分组。
5. **关键断点**：对外 RPC `sidebarInputs.pairedServerRows` 调用 `pairedServerRowsSnapshot()` -> `normalizePairedServerRow()`（`paired-server-rows.ts:32-78`），**把 `agents` 压缩为 `activity`，丢失了 `address`/`prompt`/`lastAssistantMessage`**；而未裁剪的 `entry.rows` 目前仅经由单主机 `mobileRelay.hosts.worktrees` 面向手机端读取，无 CLI 聚合入口。

### 5.2 CLI `worktree ps --since` 跨主机扇出链路

1. `runWorktreePs`（`worktree-ps.ts:32-36`）在 `since !== undefined` 时调用 `readWorktreePsAcrossServers`。
2. 先调本机 `worktree.ps`，取出 `result.hostScope.omittedHostIds`。
3. **关键断点 A（静默漏主机）**：`omittedHostIds` 来自 `listKnownExecutionHostIds()`（`terminal-list-host-scope.ts:18-44`），只看 `workspaceSessionsByHostId`、`repos`、`folderWorkspaces`，**不读 `orca-environments.json`**。未在本地打开过 tab 的配对主机不会出现在 `omittedHostIds`。
4. **关键断点 B（Profile 路径与重复读盘）**：`worktree-ps-fleet.ts:28-36` 在循环内为每台主机重复读 `listEnvironments(getDefaultUserDataPath())`（未使用 `client.userDataPath`），并新建 `RuntimeClient` 冷拨号，超时 15s。
5. **关键断点 C（地址标注被跳过）**：`worktree-ps.ts:39-43` 对 `since !== undefined` 直接跳过 `annotatePsRows`，导致跨主机输出缺少 `environmentName` 与可路由 CLI selector。

### 5.3 跨主机 Peer Mail 通信链路

1. 发送：`home` 侧 `sendPeerMail` 校验目标非 `@all`/`run:`/`dispatch:`/`task:`、非 payload 字段、调用方非远端受控 worker → 调 `requirePeerMailServer`（先发 `status.get` 校验远端能力）→ `openHomePeerMailConversation` → `deliverPeerMail` 调用远端 `orchestration.peerMailDeliver` → `ensureOrchestrationPeerMailRelay` 启动长轮询。
2. 接收：远端 `peerMailDeliver` 校验 `requireRuntimePairing`（`clientKind === 'runtime'` + `authenticatedCallerFingerprint`）→ 拒绝发给远端受控 worker → 写入 `peer_mail_conversations(role='peer')` 与 `messages` → `notifyMessageArrived` 唤醒目标。
3. 回复：远端执行 `orchestration reply --id <msg_id>` → `replyOverPeerMail` 命中 `role === 'peer'` → `queuePeerMailReply` 写入 `federation_relay_items(direction='to_home', kind='peer_mail')` → `notifyPeerMailQueued` 唤醒挂起的 `peerMailPull` 长轮询。
4. 拉回：`home` 侧 `PeerMailRelay.pullOnce` 收到回复 → `importReply` 解析 `peerMailLocalRecipient` → 入库并唤醒发起方 → 调用 `orchestration.peerMailAck`。
5. **关键断点**：
   - `peer-mail-relay.ts:306-326`：若发起方原终端已退出/重开导致 `resolveBareOrchestrationRecipient` 失败，回复仍按旧 handle 落库并 ack，**无退信通知**；
   - `peer-mail-relay-environments.ts:12-18`：`peer_mail_conversations` 无关闭状态，一旦建过 `home` 会话，20s 长轮询会永久运行直到服务器被移除；
   - `peer-mail-send.ts:45-51` & `peer-mail-methods.ts:150-157`：受其他 Run 托管的 worker 终端既不可发送也不可接收 Peer Mail；
   - Cloud Relay 明确禁止 `scope: 'runtime'`（`mobile-relay-pairing-offer.ts:83-90`），主机间仅支持直连 E2EE WebSocket 或 SSH 隧道。

## 6. 数据、状态、配置与依赖

- **主机注册存储**：`<userDataPath>/orca-environments.json`（及 sidecar），通过 `listEnvironments(userDataPath)` 读取。
- **本机仓库与项目存储**：`RuntimeStore` 的 `getRepos()`、`getProjects()`、`getProjectHostSetups()`、`getProjectGroups()`、`getFolderWorkspaces()`、`getWorkspaceSessionHostIds()`。
- **编排数据库（SQLite）**：`peer_mail_conversations`、`peer_mail_messages`、`federation_relay_items`、`messages`（`src/main/runtime/orchestration/db/federation/peer-mail-store.ts`）。
- **跨主机身份稳定性**：`environmentId` 属于发起方本地配置，`runtimeId` 随进程重启变化，`installationId` 为持久化 profile 身份（参考 `跨主机会话关联.md`）。

## 7. 约束与改动触点

### 7.1 仓库与 Fork 硬约束

- `AGENTS.md` 与 `docs/reference/fork-maintenance.md`：
  - 新功能必须登记在 `config/fork-features.jsonc` 和 `config/architecture-policies.jsonc`，通过 `pnpm check:fork-features`、`pnpm check:architecture-policies`、`pnpm check:fork-docs`；
  - 新代码放在 feature-owned 路径（`src/shared/<feature>/`、`src/main/<feature>/`、`src/cli/<feature>/`），上游文件仅允许最小注册 Seam；
  - **每个功能必须同时覆盖本地访问和 SSH/远端主机访问两种场景**，逐项明确执行位置、读写文件/端口归属与断联表现；
  - 不假设所有工作区都是 Git worktree，必须兼容 Folder Workspace。

### 7.2 现有同类扩展触点

- CLI 命令规范注册：`src/cli/specs/index.ts:50-103`（同类 Fork 触点：`LOCAL_TASK_COMMAND_SPECS`、`GOAL_COMMAND_SPECS`）
- CLI Handler 懒加载注册：`src/cli/dispatch/handler-group-manifest.ts:13-52`（同类 Fork 触点：`LOCAL_TASK_HANDLER_GROUP`、`GOAL_HANDLER_GROUP`）
- RPC 方法注册：`src/main/runtime/rpc/methods/rpc-method-registry.ts:258-264`
- 桌面热缓存只读读取点：`src/main/runtime/sidebar-inputs/workspace-rows/paired-server-rows-producer.ts:253-273`
- Peer Mail 发信与中继扩展点：`src/main/runtime/rpc/methods/orchestration/messaging/peer-mail-send.ts:89-93`、`src/main/runtime/orchestration/federation/peer-mail/peer-mail-relay.ts:271-285`

## 8. 事实、推断与未知

### 已确认事实

- 上述第 2~7 节所有代码路径、行号与数据结构均已直接读取当前分支（`fork/integration`）源码核实。
- `PairedServerRowsProducer` 在桌面主进程（`ORCA_SIDEBAR_INPUTS_IS_MAIN`）中同时保存未裁剪的 `entry.rows` 与 `entry.catalog`。
- Peer Mail 单向建联后支持全双工回复，但服务端不回拨发起方。

### 有证据支撑的推断

- 若桌面端无打开窗口且无移动端订阅，`PairedServerRowsProducer` 的 `hasDemand()` 可能返回 `false`，30s 兜底轮询不会自动运行，此时 `entry.rows` 可能停留在上次事件/接触时刻；按需查询时需区分热缓存新鲜度并提供显式强刷机制。
- Headless `orcad` 启动路径可能未挂载 `runtime.pairedServerRows`（依赖 `ORCA_SIDEBAR_INPUTS_IS_MAIN` 与 `attach(hosts)`），因此服务端聚合必须具备无缓存时的并发拨号降级路径。

### 未知项与待运行时验证

- **待验证 1**：Headless `orcad` 上 `ORCA_SIDEBAR_INPUTS_IS_MAIN` 与 `runtime.pairedServerRows` 的实际初始化状态（需在真实 headless `orca serve` 进程中确认）。
- **待验证 2**：Mini 通过托管 SSH 隧道连接 Dbox 时，在 Mini 休眠唤醒或 SSH 瞬断后，`PairedServerRowsProducer` 与 `PeerMailRelay` 的重连恢复耗时及 `inContact` 状态切换延迟。
- **待验证 3**：同一项目同时存在 `ssh:<targetId>` 工作区与同一台远端机的 `runtime:<envId>` 配对工作区（过渡/迁移态）时，去重与 `hiddenHostIds` 过滤的具体表现。

## 9. 关键文件索引

| 文件                                                                            | 关键符号                                 | 作用                                                   |
| ------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------ |
| `src/shared/project/host-setup/project-host-setup-projection.ts`                | `getProjectIdentityKey`                  | 跨主机项目唯一键推导                                   |
| `src/shared/sidebar-list/catalog/sidebar-project-catalog.ts`                    | `buildSidebarProjectCatalog`             | 合并本机与多台配对服务器项目目录                       |
| `src/shared/sidebar-list/catalog/paired-server-catalog.ts`                      | `fetchPairedServerCatalog`               | 拉取单台配对服务器仓库/项目/分组                       |
| `src/shared/sidebar-project-merge/sidebar-project-name-groups.ts`               | `buildSidebarProjectNameGroupsForSetups` | 侧栏同名项目合并规则                                   |
| `src/main/runtime/sidebar-inputs/workspace-rows/paired-server-rows-producer.ts` | `PairedServerRowsProducer`               | 桌面热缓存配对服务器原始 `worktree.ps` 行与目录        |
| `src/main/runtime/terminal/query/terminal-list-host-scope.ts`                   | `listKnownExecutionHostIds`              | 计算 `omittedHostIds`（未含 `orca-environments.json`） |
| `src/cli/workspaces/worktree-ps-fleet.ts`                                       | `readWorktreePsAcrossServers`            | CLI 现有跨服务器扇出实现                               |
| `src/cli/workspaces/worktree-ps.ts`                                             | `runWorktreePs`                          | `worktree ps` CLI 入口（`--since` 跳过地址标注）       |
| `src/main/runtime/rpc/methods/orchestration/messaging/peer-mail-send.ts`        | `sendPeerMail`                           | Peer Mail 主动发送入口                                 |
| `src/main/runtime/rpc/methods/orchestration/messaging/peer-mail-reply.ts`       | `replyOverPeerMail`                      | Peer Mail 双向回复入口                                 |
| `src/main/runtime/orchestration/federation/peer-mail/peer-mail-relay.ts`        | `PeerMailRelay`                          | home 侧长轮询拉取与导入回复                            |
| `src/main/runtime/rpc/methods/orchestration/federation/peer-mail-methods.ts`    | `ORCHESTRATION_PEER_MAIL_METHODS`        | 远端收信、长轮询与确认 RPC                             |

## 10. 关联文档与过程件

- 需求文档：[requirements/跨主机项目会话感知与协作.md](../requirements/跨主机项目会话感知与协作.md)
- 既有参考方案：[docs/issue/本地任务管理/solutions/跨主机会话关联.md](../../本地任务管理/solutions/跨主机会话关联.md)
- 既有侧栏合并记录：[docs/issue/侧栏项目合并/journal.md](../../侧栏项目合并/journal.md)

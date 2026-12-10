---
title: '跨主机项目会话感知与协作 实施交接文档'
document_type: handoff
status: completed
created: 2026-12-05
updated: 2026-12-10
issue: 'Fartown/orca#186, Fartown/orca#197, Fartown/orca#228'
---

# 跨主机项目会话感知与协作 — 实施交接文档

> **关联 Issue**：`Fartown/orca#186`、`Fartown/orca#197`、`Fartown/orca#228`
>
> **当前定位（2026-12-10 收尾）**：阶段 1（`Fartown/orca#198`，合入提交 `bff17d53f9b`）与阶段 2（`Fartown/orca#199`，合入提交 `8bd1c270df9`）均已落地 `fork/integration`。本文档保留原始锁定决策、避坑清单及落地后补充说明，供后续维护、上游同步与跨平台补验查阅；阶段 2 最终落地协议见 [单向 NAT 项目会话协作协议](solutions/单向NAT项目会话协作协议.md)。

---

## 1. 必读文档与阅读顺序

| 顺序 | 文档                                                                                           | 状态  | 用途                                                                                      |
| ---- | ---------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------- |
| 1    | [baseline.md](baseline.md)                                                                     | 锁定  | 全部已确认需求（R1～R6）、决策（D1～D14）、参考实现复用要求与「明确不做」红线             |
| 2    | [requirements/跨主机项目会话感知与协作.md](requirements/跨主机项目会话感知与协作.md)           | ready | 正式需求 `REQ-001`～`REQ-004`，含本地与 SSH/远端双场景验收标准                            |
| 3    | [solutions/跨主机项目会话感知与协作技术方案.md](solutions/跨主机项目会话感知与协作技术方案.md) | ready | 终稿定板技术方案（阶段 1 纯 CLI + 阶段 2 复用 `client-asks`），已通过多轮独立源码核验评审 |
| 4    | [research/current-implementation.md](research/current-implementation.md)                       | ready | 仓库现状代码调研（项目归并、CLI 发现、Peer Mail、SSH/配对传输底座）                       |
| 5    | [journal.md](journal.md)                                                                       | ready | 决策演进历史（D-001～D-008）与工作流记录                                                  |

> 注意：[solutions/项目协作hub与两跳中继子方案.md](solutions/项目协作hub与两跳中继子方案.md) 已标记 `superseded`（已被 D-005 取代），**仅作历史存档，实施时不要参考**。

---

## 2. 已锁定决策与架构红线（不可偏离）

1. **两阶段解耦交付**：
   - **阶段 1（独立 PR，优先）**：纯 CLI `orca project sessions`，**严格零 `src/main/` 改动、零新增主进程 RPC、零前端 UI 改动、零 DB Schema 改动**；完整覆盖 `REQ-001`、`REQ-002`、`REQ-003` 及双向对称配对下的原生 Peer Mail 跨机沟通。
   - **阶段 2（独立后续 PR）**：单向 NAT 下非发起方（如 Dbox）主动感知与反向协作，完整覆盖 `REQ-004`；零新 SQLite 库、零 Schema 变更，复用既有 `client-asks` / `paired-server-asks` 长轮询与 `peerMailReturn` 链路。
2. **默认归并与输出口径（D13 / D14 已确认）**：
   - 项目归并默认沿用桌面侧栏行为：一级 `getProjectIdentityKey` 权威 `projectId` > 二级 `sidebar-project-merge` 侧栏同名合并（含项目组继承、`protectedCheckout` 保护与跨项目组隔离），提供互斥的 `--no-name-merge` 与 `--match-name-loose`。
   - 发现结果默认返回 ≤500 字符摘要（`prompt`、`lastAssistantMessage`）及只读查看命令（`readCommand`），提供 `--minimal` 隐藏摘要与只读命令。
   - 阶段 1 CLI 侧必须确保 `orca-environments.json` **零写盘**（不能因只读查询更新 `lastUsedAt` 或其他字段），也不得唤醒休眠终端或隐式创建/修改 `peer_mail_conversations`。
3. **阶段 2 人机授权与隐私边界**：
   - 授权写接口只允许运输层证明的 Mini 本机桌面端 IPC 调用（`ctx.caller?.kind === 'desktop' && ctx.pairedDeviceId === undefined && isPersonCaller(ctx)`），CLI 仅保留只读 list。
   - 授权数据存独立 `0600` sidecar `<userDataPath>/cross-host-session-grants.json`，不改 `orca-environments.json` 与 `orchestration.db`。
   - Mini 出机前必须先按项目交集过滤再上报轻量摘要，绝不向远端暴露无关私有项目。
4. **明确不做（Out of Scope）**：
   - 不做两跳中继路由器（Dbox-1 → Mini → Dbox-2）与独立路由数据库；
   - 不修改 Cloud Relay 协议开放 `scope: 'runtime'`；
   - 不打破受外部 Run 托管的 Worker 与协调者的既有隔离边界；
   - 不自动迁移或接管远端会话进程。

---

## 3. 阶段 1 实施蓝图（纯 CLI，零 `src/main/` 改动）

### 3.1 推荐模块落点（遵守 Fork 隔离规范）

- **共享纯逻辑（`src/shared/cross-host-project-sessions/`）**：
  - 契约类型（`ProjectSessionsResult`、`ProjectSessionItem`、`HostCatalogSnapshot` 等）；
  - 安全配对服务器选择器与未保存 `--pairing-code` 公钥指纹（`paired-server-selector.ts`）；
  - 外部选择器编解码（`host-checkout:` / `project-default:` / `host-project:` / 权威 `projectId`）、托管主机折叠、侧栏项目组继承与逻辑项目分组、调用方锚点定位、会话路由与 `isSelf` 判定。
- **跨平台 CWD 包含判定下沉（`src/shared/file-access/workspace-cwd-containment.ts`）**：
  - 将 `src/cli/workspace-selection/caller-cwd-containment.ts` 核心纯逻辑下沉到 `src/shared/file-access/`，原 CLI 文件改为薄包装。
- **CLI 命令与聚合（`src/cli/cross-host-project-sessions/`）**：
  - 命令规格（`orca project sessions`）、懒加载 handler group、主端点探测、配对服务器并发扇出（并发池 = 4，单机 3s / `--fresh` 5s，总预算 6s / `--fresh` 8s，单次不重试）、跨 shell 命令渲染与文本输出。
- **Skill 指南同步**：
  - 更新 `skill-guides/orca-cli.md` 并运行 `node config/scripts/skills/bundle-generation/generate-bundled-skill-guides.mjs --write` 同步 `src/cli/skills/bundled-skill-guides.ts`。

### 3.2 预计需登记的既有 CLI Seam

实施阶段 1 时，需把新增文件与下列既有 CLI seam 补齐到 `config/fork-features.jsonc` 和 `config/architecture-policies.jsonc`（本方案 PR 中暂只登记 `docs/issue/跨主机项目会话感知与协作/**`）：

- `src/cli/specs/index.ts`（注册 `PROJECT_SESSIONS_COMMAND_SPECS`）
- `src/cli/dispatch/handler-group-manifest.ts`（注册懒加载 handler group）
- `src/cli/workspace-selection/caller-cwd-containment.ts`（委托到 `src/shared/file-access/workspace-cwd-containment.ts`）
- `src/cli/arguments/shell-command-quote.ts`（保持 `quoteCliCommandArgument(value: string)` 严格一元签名，另导出带目标 shell 参数的转义函数）
- `src/cli/runtime/connection/{types,runtime-restart-wait,transport,local-runtime-send,runtime-source-fence,remote-runtime-compat-gate}.ts` 与 `src/cli/runtime/client.ts`（贯通 `deadlineMs`、`signal`、`skipUsageRecord` 与只读远端公钥 getter）
- `skill-guides/orca-cli.md` 与 `src/cli/skills/bundled-skill-guides.ts`

---

## 4. 阶段 1 避坑清单（前期试作经独立 Codex 评审已证实的 23 项问题）

> 说明：前期做过一版阶段 1 试作并跑了三路独立 Codex `work-review` + 反证复核，共证实 **14 条阻塞 + 8 条重要 + 1 条命名规范问题**。试作代码未合入本分支，以下将全部已证实坑点按子系统沉淀为硬核检查项，供接手方直接规避。

### A. 只读零写盘（阻塞）

1. **兼容预检同样会写 `orca-environments.json`**：`RuntimeClient.call` 外层跳过 `recordRuntimeEnvironmentUsage` 不够，新建配对 `RuntimeClient` 首次调用 `remoteCompat.send()`（`src/cli/runtime/connection/remote-runtime-compat-gate.ts`）内层也会写盘。必须把 `skipUsageRecord` 贯通到 `RemoteRuntimeCompatGate.send`，并在单测中用真实 `RuntimeClient` + 临时 Profile 目录校验查询前后 `orca-environments.json` 字节完全不变。

### B. 10 秒共享截止与资源释放（阻塞 + 重要）

2. **主端点 10 秒截止必须覆盖来源预检与图就绪探针**：`local-runtime-send.ts` 中的 `fence.check()`（`runtime-source-fence.ts` 默认 60s）与重启后的 `isGraphReady()`（固定 1000ms）必须全部接入剩余预算与 `AbortSignal`，不能只给业务 `sendRequest` 传 `deadlineMs`。
3. **主端失败须中止配对扇出，取消重启等待须清定时器**：主端强依赖（`repo.list` / `worktree.ps`）失败时，必须立即 `abort` 共享扇出控制器并停止 worker 领取新配对任务；`RuntimeRestartWait` 响应 `AbortSignal` 提前返回时必须 `clearTimeout` 清理底层 sleep 定时器。

### C. 项目归并、锚点、托管 SSH 折叠与 `isSelf`（阻塞 + 重要）

4. **显式 `--project B` 绝不能混入 cwd 锚点 A**：在项目 A 目录执行 `orca project sessions --project B` 时，只能在**未传 `--project`（按 cwd 自动推断）**时做锚点保底（如 Folder Workspace）；显式选择时必须严格只保留选中逻辑组的仓库与工作区。
5. **默认归并必须复用侧栏项目组继承**：参照 `src/shared/sidebar-list/catalog/sidebar-project-catalog.ts` 与 `src/shared/project/groups/project-group-inheritance.ts`，未显式分组的远端同仓副本在侧栏会继承权威项目已有组。实施时须区分“未设置组”与“显式无组”，在保留主机局部组 ID 隔离的前提下复用继承逻辑，否则同一权威项目会横跨两个容器而被 `sidebar-project-name-groups` 排除。
6. **`--match-name-loose` 不得拆散异名同仓，且外部选择器必须全局唯一可往返**：宽松模式须先按权威 `projectId` 归并，再按归一化名称连通合并等价组；生成的 `host-checkout:` / `project-default:` / `host-project:` / 权威 `projectId` 必须保证在当前逻辑组集合中唯一，能原样回填选中原组而不再报 `ambiguous_project`。
7. **托管 SSH 折叠与 `isSelf` 迁移不能跨检出错配**：非 relay 托管 SSH 折叠到 `runtime:<envId>` 时，目标机同一 Git 项目可能有多个受保护检出（`/checkout1`、`/checkout2`）。锚点迁移须**优先按精确路径/检出身份匹配**，仅当目标主机该权威 `projectId` 候选唯一时才用 ID 回退；`isSelf` 必须先在调用方原始分区确认对应会话行再迁移，绝不能直接放开折叠后整台 `runtime:<envId>` 主机分区。
8. **远端 CWD 包含判定必须做纯词法归一化**：下沉 `workspace-cwd-containment.ts` 时，远端路径（如 `/work/a/../b`）必须按执行端路径风格（POSIX / Win32）消除 `.` 与 `..` 段，但不访问本机文件系统；否则既有 `caller-host-worktree-selection` 也会回归。
9. **同最大深度命中多个不同逻辑项目时须报歧义**：同一 CWD 若同时命中 Git 工作区与 Folder Workspace 等不同逻辑项目且深度相同，不得按遍历顺序静默猜第一个，应抛出 `ambiguous_project`。
10. **配对快照保序收集保证选择器确定性**：并发扇出不要按响应完成先后 `push` 快照，应按 `savedEnvironments` 槽位保序收集，并在生成外部选择器前对组内成员做确定性排序。
11. **文本模式歧义错误必须给出可复制候选**：抛出 `ambiguous_project` 时，除结构化 `data.candidates` 外，必须在 `data.nextSteps` 中附上每个候选对应的 `orca project sessions --project <selector>` 命令，确保非 `--json` 用户可直接复制恢复。

### D. 截断与异常完整性标记（阻塞）

12. **`truncated` 必须从全量端点快照汇总**：某主机 `worktree.ps` 返回 `truncated: true` 但目标项目工作区恰好全部落在分页外时，不能只看筛选后的 `matchedWorktrees`；必须在项目过滤前从端点快照汇总到主机摘要与顶层 `partial: true`。
13. **配对清单读取失败不能静默伪装为空清单**：区分合法空 Profile 与 `listEnvironments()` 读取/解析异常；发生异常时保留本机在线结果，并在 `unreachableHosts` 与顶层 `partial: true` 中明确报告原因。

### E. SSH RPC 真实契约与远端隔离（阻塞）

14. **SSH 目标名称字段为 `label`，旧版 `ssh.listTargets` 需补态**：对照 `src/main/runtime/rpc/methods/ssh/ssh.ts` 与 `src/cli/hosts/host-selector-alternatives.ts`，`ssh.listTargetSummaries` 的显示名字段是 `label`（再回退 `name`/`host`/`id`）；回退旧接口 `ssh.listTargets` 时缺 `connected`/`remotePlatform`，需在剩余预算内按需调 `ssh.getState` 补齐。
15. **远端直连模式下绝不泄漏本机其他 targetId**：当 `client.isRemote === true`（`--environment` / `--pairing-code`）时，查询 `ssh.getState` 的目标集合只能来自该远端自身返回的 SSH 列表，绝不能遍历发起机本机的 `savedEnvironments`。
16. **发现上下文补充识别 `ORCA_CLI_EXECUTION_HOST=ssh:<id>`**：按方案 §4.2，在既有完整 orchestration SSH 兼容戳之后回退解析合法的 `ORCA_CLI_EXECUTION_HOST`（仅用于发现锚点与渲染目标，不作授权凭据）。

### F. 跨 Shell 安全转义、CLI 参数与指南（阻塞 + 重要）

17. **安全环境名白名单必须排除所有跨 Shell 元字符**：`selectSafePairedServerArg` 不能放行 `$`、`%`、`&`、`!` 等字符（它们在 `unknown_win32` 双引号或 PowerShell 混合字符分支中会被展开）。建议严格限定为跨 shell 零转义安全字符集（如 `/^[a-zA-Z0-9._:@-]+$/` 且非 `-` 开头、非 `local`、大小写唯一且通过 `resolveEnvironmentFromStore` 往返），否则一律回退稳定 `environmentId`。同时 SSH 缺少远端平台证据时不得猜测为 `posix`。
18. **显式 `--environment local` 覆盖 `ORCA_ENVIRONMENT` 时须保留目标**：当环境存在 ambient `ORCA_ENVIRONMENT` 且用户显式用 `--environment local` 查询本机时，生成的本机 `terminal read` / `agent read` / `orchestration send` 命令必须保留 `--environment local`，防止复制后路由到另一台远端机。
19. **本机命令复用当前可执行名**：参照 `src/cli/orchestration/recovery/runtime-compatibility.ts` 的 `resolveOrchestrationCliExecutable()`，Linux 桌面/开发版（`orca-dev` / `orca-ide`）下本机命令不要写死 `orca`（SSH 远端继续用 `orca`）。
20. **新布尔参数必须登记 `booleanFlags`**：在命令 spec 中登记 `active-only`、`fresh`、`no-name-merge`、`match-name-loose`、`minimal` 为布尔开关，防止 `--minimal=true` 被解析为字符串通过校验却被 `=== true` 静默忽略。
21. **指南受控 Worker 恢复命令参数为 `--id`**：真实 `run-show` 定义（`src/cli/specs/orchestration.ts`）使用 `--id <runId>` 而非 `--run`；指南中同时说明远端未知协调者需由对应主机侧提供地址，并同步重新生成 `bundled-skill-guides.ts`。

### G. 复用、命名与真实边界测试（重要 + 一般）

22. **复用已有共享工具并禁止模糊文件名**：复用 `src/shared/execution-host/execution-host.ts` 的主机归属解析与 `src/shared/remote-runtime/e2ee/node/e2ee-crypto.ts` 的 32 字节公钥解码（保留外层快照端点归属与 URL-safe/unpadded Base64 归一化）；禁止使用 `*-helpers.ts` / `*-utils.ts` 等 `AGENTS.md` 明令禁止的文件名；注意仓库 `oxlint` 的单文件 300 行 `max-lines` 限制（含既有 `src/cli/runtime/client.ts` 已贴近 300 行）。
23. **单测必须经真实公开入口覆盖生产边界**：不直接修改私有字段；覆盖真实 `RuntimeClient` + 临时目录零写盘、真实重启标记与 `fence.check` 预算、完整 `parseArgs` + 特殊环境名渲染串、WSL 多发行版同路径隔离与侧栏项目组继承等核心不变量。

---

## 5. 阶段 2 落地补充说明（已随 PR #199 合入，覆盖 REQ-004）

阶段 2 按 [《单向 NAT 项目会话协作协议》](solutions/单向NAT项目会话协作协议.md) 落地，除主方案 §5 与 §6 之外，以下实装收敛边界需在后续维护与上游同步时持续保持：

- **项目归并复用**：阶段 2 复用阶段 1 的共享归并与侧栏默认规则（含无 Git remote 同名目录、Folder Workspace 父组区域、项目组继承与受保护独立检出）。Mini 按 Dbox 自有目录 + Mini 自有目录顺序计算同组交集并先过滤再上传，Dbox 查询与首信以本机真实成员为锚点，Mini 入箱与续信均重算成员关系。
- **授权代际与撤权水位**：Mini 桌面端通过 `isPersonCaller` 写 `<userDataPath>/cross-host-session-grants.json`（`0600`，含单调 `revision` 与 `pendingRevokeRevision`），本机 CLI `orca project sessions-collab list` 只读查询；Dbox 在 `<userDataPath>/cross-host-session-revocations.json`（`0600`）持久化最高授权版本、撤权水位与待结案进度，迟到旧代摘要与旧线程不能绕过水位恢复。
- **单向共享连接与旧版隔离**：项目请求统一走 `sharedReadyOnly` 复用既有已认证共享连接，失联零拨号；项目会话 ID 使用 `projectconv_` 且在两端表行以 `role='home'` + `environment_id=NULL` 隔离旧版扫描，避免旧进程按普通 Bot / 回复误确认。
- **普通 PTY 与旧版 Dbox 兼容**：新版双端协商后支持原生 Chat 与普通 PTY（`term_*`）双向收发并拒绝受控 Worker；连接旧版 Dbox 时桌面设置页提示升级并禁用新开启，但允许关闭已保存的历史授权。

以下为原始阶段 2 实施蓝图存档：

1. **Mini 本机桌面端授权与独立 sidecar**：
   - `projectSessions.collabAllow` / `collabDisallow` 强制校验 `ctx.caller?.kind === 'desktop' && ctx.pairedDeviceId === undefined && isPersonCaller(ctx)`；
   - 独立 `0600` 文件 `<userDataPath>/cross-host-session-grants.json`（含 `pendingRevokeSync` 原子落盘标记）；桌面端设置页复用 `BotPairedServersWhoCanAsk` 交互模式；CLI 仅提供只读查看。
2. **原子项目目录交集缓存（fail-closed）**：
   - 新增 `projectSessions.getProjectCatalog` 原子返回保留分组与受保护检出边界的 `ShareableProjectDescriptor[]` 及 `projectSetHash`；
   - Mini 侧由 `reposChanged` + TTL 驱动刷新，失效/超期时 fail-closed 不上报任何项目摘要。
3. **复用 `PeerMailClientAsksPull` 长轮询与离线态**：
   - 互斥三分支区分目录失配、`unchanged` 缺摘要与全量安装；收发双端强制 32 KiB UTF-8 校验；
   - 独立有界离线表按项目键保留 `lastSeenWallMs`；项目独占 relay 的 `pullOnce` / `run()` / `stop()` 严格 `readyOnly: true` 零拨号；`connectedClientRosters` 过滤零 Bot 监听者保证 `orca bot list --all-computers` 零变化。
4. **全五跳 `collabScope: 'project_session'` 隔离、先落库后 ACK 与三态撤权**：
   - 贯通 `storePeerMailForAgent`、`PeerMailRelayPayload`、`peerMailReturn` 与本地父消息兜底；
   - 60s 单调时钟租约同时覆盖 `--on-client` 首信与 `reply` 续信；未授权/越界/退出/受控 Worker 回传机器可读拒信原因码并落库至 Dbox 邮箱；撤权覆盖首信与 `client_reply` 且按单条消息事务结案、不误伤同配对 Bot。

---

## 6. 门禁与验收自检清单

### 6.1 仓库必过门禁（代码 PR 合入前）

```bash
pnpm check:changed
pnpm run check:fork-features
pnpm run check:architecture-policies
pnpm run check:fork-docs
node config/scripts/skills/bundle-generation/generate-bundled-skill-guides.mjs --check
python3 ~/.claude/skills/task-leader/scripts/validate_task.py docs/issue/跨主机项目会话感知与协作
```

> 提醒：按仓库规则，实现 PR 需补充 `docs/issue/跨主机项目会话感知与协作/tests/cases/*.md`（须同时包含本地与 SSH 场景用例），并在真机实测通过后才可将对应 `REQ-<n>` 标为「已实现」；验证产物放 `.docs/<topic>-ui-validation/<date>/{scripts,evidence,build}`。

### 6.2 阶段 1 真机与端到端待测矩阵（7 类）

1. **只读零写盘**：已保存且到达 `lastUsedAt` 写入周期的在线配对主机执行 `orca project sessions --json`，对比查询前后 `orca-environments.json` 字节完全不变。
2. **共享 10s 截止与扇出预算**：覆盖有效重启标记、来源戳换代、慢 graph probe、>4 台配对机含离线/慢节点，验证主端 ≤10s、配对 3/6s（`--fresh` 5/8s）、无残留 timer/socket。
3. **跨主机归并、Folder、SSH 折叠与 `isSelf`**：A 目录显式选 B、侧栏继承组同名合并、异名同仓、同机双受保护检出、Folder 合成行、桌面/新托管 SSH/旧 relay 入口。
4. **不完整与降级**：小 `--limit` 截掉目标项目、损坏配对清单、断联 SSH、未保存 `--pairing-code`、弱 RPC 超时，确认 JSON 与文本均标 `partial: true` 与原因。
5. **多 Profile 与 `--environment local`**：双 Profile 隔离、`ORCA_ENVIRONMENT` + `--environment local` 复制命令命中本机、直连远端不泄露本机其他 targetId。
6. **跨平台 / 多壳往返**：Windows `cmd` / `PowerShell` / `Git Bash` / Windows SSH 未知 shell / 双 WSL 发行版，覆盖 `$` / `%` / `&` / `--blue` / `local` / 重名 / 名称撞 ID 环境名。
7. **原生 Peer Mail 双向闭环**：Mini A 发现并联系 Dbox B，B 无需反向配对直接 `reply` 拉回唤醒 A；受控 Worker 拒绝后按 `run-show --id` 排查。

---
title: '跨主机项目会话感知与协作'
slug: '跨主机项目会话感知与协作'
status: testing
created: 2026-11-28
updated: 2026-12-27
external_ids: ['Fartown/orca#186', 'Fartown/orca#197', 'Fartown/orca#228', 'Fartown/orca#232']
---

# 跨主机项目会话感知与协作 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                           | 状态         | 说明                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------- |
| 需求     | [requirements/跨主机项目会话感知与协作.md](requirements/跨主机项目会话感知与协作.md)           | ready        | 原始事实、REQ-001~004（含本地与SSH/远端场景）及落地状态                                             |
| 交互     | -                                                                                              | not-required | 纯 CLI 与主进程 RPC/编排能力，阶段 2 仅在既有服务器设置页增加开关                                   |
| 调研     | [research/current-implementation.md](research/current-implementation.md)                       | ready        | 多主机项目归并、CLI 发现缺陷与 Peer Mail 现状代码调研                                               |
| 方案     | [solutions/跨主机项目会话感知与协作技术方案.md](solutions/跨主机项目会话感知与协作技术方案.md) | ready        | 终稿定板：阶段 1 纯 CLI 聚合（`#198` 合入）+ 阶段 2 桌面端授权开关与复用 client-asks（`#199` 合入） |
| 方案     | [solutions/项目协作hub与两跳中继子方案.md](solutions/项目协作hub与两跳中继子方案.md)           | superseded   | 已由 D-005 取代的历史重型 Hub/两跳子方案存档                                                        |
| 方案     | [单向 NAT 项目会话协作协议](solutions/单向NAT项目会话协作协议.md)                              | ready        | 阶段二目录、配对授权、线程与撤权落地协议（已随 `#199` 合入）                                        |
| 交接     | [实施交接文档](handoff.md)                                                                     | completed    | 阶段 1/2 锁定决策、避坑清单与落地后补充说明                                                         |
| 测试用例 | [项目会话发现与路由](tests/cases/项目会话发现与路由.md)                                        | ready        | 覆盖阶段 1 的本地、SSH、配对发现与原生收发                                                          |
| 测试用例 | [反向协作授权与目录](tests/cases/反向协作授权与目录.md)                                        | ready        | 阶段二真实授权、目录、共享连接、受控 Worker 与断联离线验收                                          |

## 2. 决策点记录

### D-008 用户确认两项基线物理/只读边界全选 A 并批准进入阶段 1 纯 CLI 编码

- 日期：2026-12-05
- 背景：方案完成多轮独立复审并闭环全部可客观落地的源码对齐项后，仅余两项基线边界取舍需用户拍板（阶段 2 单向 NAT 两轮间隔移除的异步有效点边界、阶段 1 严守 0 主进程改动时既有只读 RPC 固有内部记账的保留边界），同时请示开始阶段 1 编码
- 最终决定：全选 A 并启动阶段 1 纯 CLI 实现（新建功能分支 `feat/cross-host-project-sessions`）
- 原因：保持单向 NAT 轻量架构与阶段 1 零主进程改动边界，CLI 侧 `skipUsageRecord: true` 消除 `orca-environments.json` 写盘
- 影响范围：REQ-001~004，baseline.md(D14)、阶段 1 实现与测试

#### 备选项

- 确认单向异步有效点与阶段 1 零主进程只读边界，立即启动阶段 1 纯 CLI 编码
- 放弃单向长轮询并放开阶段 1 主进程改动

#### 关联文档与需求点

- 无

### D-007 用户确认 3 项默认口径（侧栏同名合并、默认摘要+只读命令、移出两跳中继）并完成 work-review 16 项问题清零

- 日期：2026-12-05
- 背景：work-review 独立评审与反证复核确认 9 项阻塞和 7 项重要问题，同时识别 3 项缺乏用户直接表态的默认口径（均已获用户确认全选 A）
- 最终决定：全选 A 并完成全部 16 项问题修订，进入 work-review 复审
- 原因：与桌面侧栏心智一致、最小化 Agent 发现成本、避免过早引入两跳状态机复杂度，同时彻底解决源码级阻塞缺陷
- 影响范围：REQ-001~004，baseline.md(D13)、主方案终稿与需求文档全部对齐

#### 备选项

- 保持默认侧栏同名合并、默认 ≤500 字摘要+只读命令（--minimal 隐藏）、移出两跳中继，并逐项修复 16 条阻塞/重要问题后执行复审
- 收紧为仅按 Git Remote 归并、默认不返摘要并保留两跳中继为阶段 3

#### 关联文档与需求点

- 无

### D-006 用户拍板二轮评审分歧：阶段 1 保持纯 CLI（0 主进程改动），阶段 2 授权入口走桌面端设置页开关（守住 isPersonCaller）

- 日期：2026-12-05
- 背景：二轮三路评审发现阶段 2 纯 CLI 授权与 isPersonCaller 铁律死锁，并提出阶段 1 是否需为离线主机新增本机只读连接态接口的分歧
- 最终决定：采用阶段 1 纯 CLI（0 主进程改动）+ 阶段 2 桌面端设置页授权开关
- 原因：阶段 1 零侵入上游主进程、旧机立即可用、同步成本最低；阶段 2 严格守住 isPersonCaller 人机边界，避免终端 Agent 自我授权风险
- 影响范围：REQ-001~004，主方案终稿与需求文档全部定板

#### 备选项

- 阶段 1 保持纯 CLI（0 主进程改动，单次探测不重试并区分 budget_exhausted）；阶段 2 在桌面端设置页新增配对服务器协作开关（复用 BotPairedServersWhoCanAsk 模式与 isPersonCaller，CLI 仅保留只读 list）
- 阶段 1 新增主进程连接态只读 RPC；阶段 2 坚持纯 CLI 交互确认授权

#### 关联文档与需求点

- 无

### D-005 架构收口简化：阶段 1 改为纯 CLI 聚合，阶段 2 轻量复用既有 client-asks（放弃新 RPC 缓存层与两跳 Hub 协议）

- 日期：2026-12-05
- 背景：前版方案为阶段 1 引入了新 RPC 与桌面缓存层、为阶段 2 引入了独立 Hub 同步协议、私有 SQLite 库与两跳状态机，复杂度远超实际问题规模；而仓库现有 worktree-ps-fleet、Peer Mail、client-asks / paired-server-asks 已具备完整底层能力
- 最终决定：采用精简统一两阶段方案（阶段 1 纯 CLI + 阶段 2 轻量复用 client-asks）
- 原因：大幅降低维护与上游同步成本，同时完整覆盖 6 类主机拓扑、6 类项目归并、8 类会话形态与 6 类异常降级场景
- 影响范围：REQ-001~004，取代 D-001/D-002/D-003/D-004 的重型实现路径，主方案 solutions/跨主机项目会话感知与协作技术方案.md

#### 备选项

- 保留重型主进程缓存 RPC + 独立 Hub 私有库两跳方案
- 阶段 1 采用纯 CLI 聚合（零主进程改动，覆盖本机/SSH/WSL/配对服务器全场景并衔接原生 Peer Mail）；阶段 2 在既有 client-asks / paired-server-asks 通道上做 4 处轻量增量（零新库/零 Schema 变更）补齐单向 NAT 下 B→A 反向发现与发信；两跳中继明确列为范围外

#### 关联文档与需求点

- 无

### D-004 两阶段解耦交付：主方案锁定 Phase 1 终稿，Phase 2 拆出独立子方案并确立六条架构红线

- 日期：2026-12-04
- 背景：三路评审对初版 Phase 2 提出 6 项 P0 阻塞问题（零历史首发断链、缺幂等与状态机、缺双向授权与 ACL、写 orca-environments.json 被剥离、改 orchestration.db v52 引发上游迁移冲突、旧版 Hub 静默吞信），并发现漏检现有 client-asks 反向通道
- 最终决定：两阶段解耦交付：先落地 Phase 1，Phase 2 以重构后的独立子方案后置单审实施
- 原因：快速交付高确定性的 Mini 侧跨主机发现与原生 Peer Mail 闭环，同时彻底根治 Phase 2 全部 6 项 P0 安全/一致性/兼容性隐患
- 影响范围：REQ-001~004，主方案 §0/§2/§12、子方案 solutions/项目协作hub与两跳中继子方案.md，修正并演进 D-002

#### 备选项

- 在主方案内同时阻塞 Phase 1 直到 Phase 2 全部协议敲定
- 主方案收口并定稿 Phase 1 立即具备开工条件；Phase 2 拆入独立子方案 项目协作hub与两跳中继子方案.md，确立私有 SQLite 库(project-mesh.db)、独立 sidecar 授权(project-mesh-grants.json)、projectMesh.v1 能力协商、双向安全绑定、可恢复两跳状态机与 client-asks 复用对照六条红线

#### 关联文档与需求点

- 无

### D-003 Phase 1 弃用 dark switch 裁剪的 PairedServerRowsProducer，改用发布版 MobileDesktopRelayHosts + Headless OrchestrationEnvironmentTransport

- 日期：2026-12-04
- 背景：三路评审核实 ORCA_SIDEBAR_INPUTS 为 dark build switch（默认 window 且打包门禁禁止 =main），发布版桌面中 runtime.pairedServerRows 恒为 null
- 最终决定：采用 MobileDesktopRelayHosts 按需缓存 + Headless OrchestrationEnvironmentTransport(readyOnly) 降级
- 原因：100% 在发布构建生效、零触碰 dark build 门禁、天然遵守 AGENTS.md Remote Host Reads 连接层门控且与 fetchPairedServerCatalog 签名直接一致
- 影响范围：REQ-001~003，主方案 §4/§5/§7/§9，替代 D-001 中关于 PairedServerRowsProducer.rawEntries() 的缓存底座描述

#### 备选项

- 基于发布版真实存在的 MobileDesktopRelayHosts（经 runtime-rpc-pairing.ts 1 行 Seam 注入）构建 fence 缓存 + 事件驱逐，Headless 降级使用 OrchestrationEnvironmentTransport(readyOnly/observeOnly)
- 每次查询全量并发拨号不做缓存
- 在 Fork 中强行开启 ORCA_SIDEBAR_INPUTS=main 并修改打包门禁

#### 关联文档与需求点

- 无

### D-002 Phase 2 采用授权 Mini Hub 推送目录与复用 federation_relay_items 两跳中继

- 日期：2026-11-28
- 背景：Peer Mail 约束 server never dials back，仅被 Mini 配对的 Dbox 无法主动感知或直连 NAT 后的 Mini，也无法联系同一 Mini 下的另一台 Dbox
- 最终决定：采用授权 Mini Hub 目录推送 + 复用长轮询两跳中继（暂定基线，待方案评审最终确认）
- 原因：不破坏 server never dials back 安全模型、零新暴露端口、星型 O(N) 管理且无 LLM 中转延迟与 token 成本
- 影响范围：REQ-004，主方案 §4.2/§6.2/§7.5/§8.1

#### 备选项

- 要求所有主机两两反向/网状直连配对
- 以授权桌面端 Mini 作为 Hub，通过 projectMesh.syncDirectory 推送同项目目录缓存，并复用 federation_relay_items(kind='hub_forward') 与 PeerMailRelay 长轮询完成反向与两跳通信
- 在 Mini 上运行常驻协调者 Bot 由 LLM 应用层中转

#### 关联文档与需求点

- 无

### D-001 新增独立 projectSessions.list 与 orca project sessions，而非侵入改造上游 worktree.ps

- 日期：2026-11-28
- 背景：现有 worktree ps --since 依赖 omittedHostIds 存在静默漏新配对主机缺陷、跳过地址标注、缺少 projectId 且强耦合上游分页与 bot 语义
- 最终决定：采用新增独立 projectSessions.list 与 orca project sessions（暂定基线，待方案评审最终确认）
- 原因：避免重度侵入上游核心文件导致周同步高冲突；同时彻底解决 omittedHostIds 漏主机、多 Profile 路径与可路由命令拼装问题
- 影响范围：REQ-001、REQ-002、REQ-003，主方案 §4/§5/§7/§8

#### 备选项

- 直接在上游 worktree.ps 与 worktree-ps-fleet.ts 上扩展 --project 与全主机扇出
- 在独立 feature 目录新增只读 RPC projectSessions.list 与 CLI orca project sessions，桌面端通过 PairedServerRowsProducer.rawEntries() 零拷贝复用热缓存，上游仅留 4 个极简 Seam

#### 关联文档与需求点

- 无

## 3. 开发记录

### 2026-12-27 服务器启动时的配对清理不再抢占手机重连

- 本轮目标：同步上游后 CI 的手机重连性能约定稳定失败，查清并修复
- 完成内容：启动时清理已删除设备的邮件，原来会强制重读配对登记文件，还会在没有消息数据库时报「仍在加载」。改为没有数据库就不清理，登记表用启动时刚读到的内容
- 代码或文档变更：project-client-device-mail.ts、project-client-session-startup.ts
- 验证证据：用 CI 失败那一片的 127 个测试文件本地整批复现，修复后连跑两次全部通过；本功能与服务器配对相关测试 47 个文件通过。桌面端和无界面服务在数据库存在时都会先加载它，有邮件要清的情况不变
- 未解决问题：无
- 下一步：随 2026-12-27 上游同步合入

### 2026-12-10 修复 Run 协调者会话项目邮件收发与 Mini 回信即时唤醒（Issue #232）

- 本轮目标：修复上轮真机边界验收中发现的两项跨主机项目邮件问题——1) Mini/Dbox 上启动了活跃 Run 的协调者终端或原生 Chat 会话因地址映射到 `run:<runId>` 被误拒（`recipient_gone`）且异步拒信未落入 `run:<runId>`；2) Mini 回复项目邮件时未通过已就绪共享连接即时刷出，极端需等待 `REFRESH_MS(20s)` + `PROJECT_MAIL_WAIT_MS(15s)`。
- 完成内容：1) 在 `project-mail-current-workspace.ts` 放行活跃 Run 协调者映射 `run:<runId>`（保留 `managed_worker` 前置拦截，不放行 `dispatch:*`），同步打通 Mini 首信入箱、Dbox 回信入箱、共用收件归属判断（`readProjectReplyThread` 与 `originalProjectMailIdentityMatches`）及同步/异步拒信通知按活跃 Run（含 `coordinator_orca_session_id_generation = consumer_generation` 代际校验）投递与唤醒；2) 新增 `project-client-reply-flush.ts`，复用 `runKeyedSerializedOperation` 与共用 `resolveProjectClientSessionContext`/`createProjectClientConnectionGuard`，在 `project-client-publisher-catalog.ts` 补齐连接代际与 60s TTL 校验（`accepted` 后安全续期），在 `project-reply-mail.ts` 触发无中断 `wakeProjectClientSessionReplyFlush` 并移除 `project-reply-authority-adapter.ts` 对 `wakeProjectClientSessionRelay` 的冗余中断；3) 经历两轮独立 `work-review`（首轮检出并经反证确认 8 条阻塞/重要项全部清零，二轮复审通过并顺手补齐 1 条代际一般项）；4) 补充 `TC-012` 规格与单测，完成隔离 Linux Electron + 单向 NAT SSH 真实验收。
- 代码或文档变更：`src/main/cross-host-project-sessions/{project-client-reply-flush.ts,project-client-publisher-catalog.ts,project-client-publish-snapshot.ts,project-client-session-relay.ts,project-client-mail-relay.ts,project-mail-current-workspace.ts,project-client-mail-inbox.ts,project-client-mail-inbox-store.ts,project-client-mail-return-rpc.ts,project-peer-reply-return.ts,project-mail-delivery-notice.ts,project-client-mail-send.ts,project-reply-mail.ts,project-reply-authority-adapter.ts,project-reply-thread.ts,project-client-mail-inbox.test.ts,project-reply-mail-store.test.ts}`、`config/fork-features.jsonc`（`dependsOn` 补登 `keyed-serialized-operations.ts`）、`docs/issue/跨主机项目会话感知与协作/{journal.md,baseline.md,tests/cases/反向协作授权与目录.md}` 及自动生成的 `docs/issue/README.md`。
- 验证证据：
  - 14 个特征单测文件 85 条用例 100% 通过；`oxlint`（0 warnings / 0 errors）、`pnpm run tc:node`、`check-fork-features`、`check-fork-docs`、`check-max-lines-ratchet`、`validate_task.py` 全通；两轮独立 `work-review` 报告见 `.docs/work-review/fix-cross-host-coordinator-mail-and-reply-wake/2026-12-10-1452/review.md`（二轮结论：评审通过）；
  - 真实 Linux 隔离 Electron + 单向 NAT SSH 实机验收通过（`4.1m`，`.docs/cross-host-project-sessions-ui-validation/2026-12-10/evidence/coordinator-and-reply-wake/coordinator-and-reply-wake-summary.json`）：Mini 协调者（`run_f8ebb525025e`）与 Dbox 协调者（`run_f23f8579f57d`）在同一 `projectconv_f1e5d9b33fb4` 线程完成四轮双向收发并全部落入各自 `run:<runId>` 邮箱；Mini 两轮回信端到端送达延迟实测 **`646ms`** 与 **`616ms`**（断联零拨号）；受控 Worker 仍被排除且直接发信被拒绝（`effectsApplied: false`）；桌面撤权后 Dbox 协调者续信被拒绝且结构化拒信通知（`msg_25d221967032`，`reasonCode: unauthorized`）落入 `run:run_f23f8579f57d`。
- 未解决问题：macOS、Windows、WSL 正式安装包实机验收与真实模型休眠后进程重启仍待外部物理机环境补验。
- 下一步：提交 PR（`Fixes #232`）并确认 GitHub CI 门禁绿灯后合入 `fork/integration`。

### 2026-12-10 收尾跨主机会话文档并完成上游同步后复验与边界验收

- 本轮目标：响应 PR `#187` 评审意见核对并收尾跨主机会话文档，在 2026-12-10 上游同步后的最新 `fork/integration`（`14550791b66`）上复验阶段一/阶段二，并补齐受控 Worker 拒绝与断联离线降级的真实 Linux 单向 SSH 边界验收。
- 完成内容：1) 逐文件比对 PR `#187` 与旧草稿工作区，将阶段二归并复用、撤权水位与旧版隔离补充说明同步收敛到主方案、[单向 NAT 项目会话协作协议](solutions/单向NAT项目会话协作协议.md)、[需求文档](requirements/跨主机项目会话感知与协作.md)与[交接文档](handoff.md)，并更新文档与需求状态；2) 登记追踪 Issue `Fartown/orca#228`，补充 `TC-011` 用例规格并刷新需求索引；3) 在最新 `14550791b66` 重建 CLI、`orcad`、`orcad-template`（`linux-x64-glibc`）与 Electron，完整复跑单测、阶段一 13 项归并 + SSH、阶段二普通 PTY 单向网络验收，以及新增的受控 Worker 拒绝 + 断联离线降级 + 重连续信边界验收；4) 清理已合入的旧工作区与分支，并准备关闭已被完整覆盖的重复方案 PR `#187`。
- 代码或文档变更：`docs/issue/跨主机项目会话感知与协作/{journal.md,handoff.md,requirements/跨主机项目会话感知与协作.md,solutions/跨主机项目会话感知与协作技术方案.md,solutions/单向NAT项目会话协作协议.md,tests/cases/反向协作授权与目录.md}` 及自动生成的 `docs/issue/README.md`。
- 验证证据：
  - 14 个登记单测文件 82 条用例全通（`31.15s`）；`check:fork-features`、`check:fork-docs` 与 `validate_task.py` 均通过；
  - 阶段一 13 项归并 + SSH + Peer Mail + 只读配置 + 断联部分结果全通；阶段二普通 PTY 单向网络命名空间收发/撤权/重授权/终端关闭全通（`3.3m`，`projectconv_0d816ef6bbd3`）；
  - 新增边界验收全通（`3.8m`）：`orca project sessions-collab list` 实测、真实受控 Worker（`ctx_f3ed36729ce4`）排除与拒绝（`remote_runtime_unavailable` / `effectsApplied: false`）、不撤权断联后 Dbox 保留本机活跃会话并标注 `offline` + `lastSeenAt` 且立即拒绝首信与旧线程续信、重连后沿 `projectconv_8f5f2e6731e2` 续信成功；完整原始证据与复跑脚本见 `.docs/cross-host-project-sessions-ui-validation/2026-12-10/README.md`。
- 未解决问题：1) macOS（本云端环境直连 `mini` 超时）、Windows、WSL 正式安装包实机验收与真实模型休眠后进程重启仍待外部设备环境补验；无 FIN 静默丢包满 60 秒租约到期当前由 `project-session-listeners.test.ts` 单测覆盖；2) 本轮实测顺带发现两项后续可优化细节（已记入验证 README）：Mini 上已启动活跃 Run 的协调者终端地址路由到 `run:<id>` 后与 `readProjectMailRecipient` 的 `recipient.to === to` 约束冲突，以及 `project-reply-mail.ts` 仅唤醒 `PeerMailRelay` 未即时唤醒 `ProjectClientSessionRelay` 的 20s 刷新休眠。
- 下一步：提交收尾 PR（`Fixes #228`），在 PR `#187` 注明对应合入提交（`#198` / `#199` / 本次收尾 PR）后关闭重复 PR；后续按需单独立项处理协调者终端收信与回信即时唤醒优化。

### 2026-12-06 修复跨主机归并和单向邮件评审问题

- 本轮目标：恢复旧下游 SSH 工作区在既有项目规则下的匹配，接通普通 PTY 的反向首信和同线程回信，补齐队列结案与授权状态。
- 完成内容：阶段一按实际物理执行主机归并并保留配对路由。阶段二补普通 PTY、精确队列回执与撤权结案、目录事件重同步、只读授权列表和旧服务器设置提示。
- 代码或文档变更：共享项目归并、项目快照与队列、Mini 服务器详情及单向 NAT 协议和测试规格。 项目邮件协议中的会话 ID 用字符串声明，继续按规范会话 ID 校验，桌面与移动端均可生成类型声明。
- 验证证据：阶段一真实 SSH、阶段二普通 PTY、原生 Chat 和旧版 Dbox 的后台 Electron 验证记录位于 `.docs/cross-host-project-sessions-ui-validation/2026-12-06/`。精确范围、分页和结案通过 SQLite 与 RPC 回归验证。
- 未解决问题：Linux 夹具之外的 macOS、Windows、WSL 与正式安装版尚待实机验证。阶段一隔离桌面复跑使用了经散列验证的既有 Node 缓存。
- 下一步：按现有评审流程复核两个 PR 与平台检查。

### 2026-12-06 接通单向配对的原生首信与双向续信

- 本轮目标：Dbox 从已有侧栏归并规则得到的共享项目会话发首信，双方沿原线程继续回复。
- 完成内容：沿用编排邮件、共享连接及既有 SQLite 事务。Dbox 和 Mini 分别持久化原始线程、派发证据、逐条确认及拒信。撤权版本在关闭入箱、队列结案和回执重放之间单调生效。
- 代码或文档变更：项目地址由发现结果生成，接入原生 CLI 发信和回复。修复 CLI 将排队回执误判为任务启动失败的问题。补充[完整收发及队列验收](tests/cases/反向协作授权与目录.md)。
- 验证证据：隔离的 Linux 桌面和真实 SSH 托管 orcad 已执行同名项目的反向首信、Mini 回信和 Dbox 续信。逐封核对消息 ID、线程 ID、收件人和仅入箱一次。实际发送覆盖精简和完整回执，断线撤权后已收到原地址发信拒绝。SQLite 定向验证覆盖丢失确认、重开数据库、收发越界、拒信通知及大消息分页。
- 未解决问题：运行中项目迁移的过渡窗口、真实旧版进程降级及 macOS、Windows、WSL 的阶段二原生收发仍需兼容性实机验收。
- 下一步：收齐独立网络中的单向配对证据，并继续兼容性回归。

### 2026-12-06 接通阶段二的单向配对会话发现

- 本轮目标：让 Dbox 从本机项目目录发现 Mini 选择共享的同项目会话，沿用既有侧栏归并规则。
- 完成内容：桌面服务器详情可管理授权。Mini 通过已就绪连接提交同项目摘要，Dbox 复核认证绑定、项目目录哈希、授权代际、序号及租约，再从本机 CLI 返回会话。断线和休眠后只保留离线状态及最后同步时间。修复本机和 SSH 裸仓库 ID 相同时错误共用项目身份的问题。
- 代码或文档变更：项目摘要、Dbox 授权水位、CLI 查询和桌面设置，补充[反向协作用例](tests/cases/反向协作授权与目录.md)。
- 验证证据：接收端 RPC 和持久化回归覆盖换代、重放、休眠、SSH 锚点、UTF-8 上限和普通 Bot 取件。CLI 使用隔离 socket 复验旧运行时、筛选和离线输出。隔离桌面与真实托管 SSH 实测默认关闭、在设置中开启、两侧不同仓库同名匹配、无关会话隔离、严格模式，以及断线撤权在重连后完成确认。
- 未解决问题：普通会话反向首信、回复、逐项确认及已有队列的撤权结案仍待联调。
- 下一步：串联原生邮件持久化和双端投递，覆盖断线、重启与改组后续信。

### 2026-12-06 实现阶段二本机授权、脱敏目录和连接约束

- 本轮目标：让阶段二通过真实桌面身份授予项目协作权限，并以阶段一的项目归并规则准备两端目录。
- 完成内容：授权按当前 Profile、服务器指纹及配对代际存储。关闭和待同步版本在同一次原子写入结束，旧代际回执不能清掉后来的撤权。配对运行时可以读取不含路径和 remote URL 的本机分组目录。联邦项目请求可使用当前已认证的共享连接，并在实际发送前核对连接与配对身份。
- 代码或文档变更：新增授权与目录 RPC、原生项目归并投影、共享连接的只就绪发送入口和关键回归测试。[协议](solutions/单向NAT项目会话协作协议.md)与[验收规格](tests/cases/反向协作授权与目录.md)记录入口及证据。
- 验证证据：隔离桌面通过真实 SSH 配对服务器验证默认关闭、开启、断线读取和离线关闭。授权文件权限为 `0600`。真实 SSH 上的配对运行时能读取脱敏目录。注册文件夹后哈希变化，本机 CLI 读取请求被拒绝。真实配对 WebSocket 回归覆盖共享连接换代与无重新拨号。
- 未解决问题：Mini 摘要同步、Dbox 查询反向会话及发信、撤权水位和回执续接仍待实现。
- 下一步：把项目目录投影接到共享连接项目分支，按分组过滤活跃摘要并通过会话列表与原生邮件入口串联。

### 2026-12-06 修正 CLI 与侧栏的项目归并并复验跨机入口

- 本轮目标：按已确认的侧栏规则，核对默认同名归并、工作区父组、项目组继承及独立检出。
- 完成内容：普通项目使用原生组 ID。同一原生项目组的跨机副本可匹配。Folder Workspace 按侧栏自己的父组区域归并，并和同名普通项目分别查询。从没有权威 ID 的真实锚点匹配同名 Git 仓库时，输出侧栏名称归并来源。托管 SSH 锚点用原生工作区归属处理折叠，保留切换返回顺序后的查询范围。
- 代码或文档变更：共享项目归并、主机折叠、选择器和回归用例，更新[技术方案](solutions/跨主机项目会话感知与协作技术方案.md)和[验收规格](tests/cases/项目会话发现与路由.md)。阶段 2 协议在独立工作区同步这一口径。
- 验证证据：两个隔离 `orcad` 经真实 SSH 验证默认、严格和宽松查询、普通目录与 Folder Workspace 范围、同组副本及受保护检出。已实际执行同名目录与同仓检出生成的发信命令和原生回信。在隔离 Electron 中复验托管 SSH 连接、断开和恢复。原始结果和复跑入口见 `.docs/cross-host-project-sessions-ui-validation/2026-12-06/evidence/results.md`。
- 未解决问题：Windows、WSL 和 macOS 实机待验，阶段 2 Dbox 反向发起待实现。Agent 使用夹具验证运行中 PTY，休眠后模型进程重新启动待验。
- 下一步：以通过验收的共享归并规则作为阶段 2 协作范围，按独立阶段推进反向发现和授权投递。

### 2026-12-06 补验桌面托管 SSH 和 Peer Mail 主动通知

- 本轮目标：在真实桌面连接托管 SSH 后验证发现、断开和重连，同时确认回信能主动通知发起方。
- 完成内容：发现桌面断开后，同一托管 SSH 主机原本既按配对运行时探测失败上报，又按 SSH 断开上报。CLI 复用桌面的 SSH 目标观测，已列出的托管目标只有在连接已确认时才走配对探测，普通独立配对保留单次认证探测。
- 代码或文档变更：调整阶段 1 的主机探测顺序，加入断开和状态未知的回归覆盖。补充 Folder Workspace、桌面托管 SSH、Peer Mail 主动通知的验收规格。
- 验证证据：工作区的 `.docs/cross-host-project-sessions-ui-validation/2026-12-06/evidence/results.md`。双 `orcad` 实测首信与回复都先把通知写入对应的运行中 PTY，再从原生邮箱读到正文。桌面连接证据包括 SSH 目标和托管服务器标识。
- 未解决问题：Windows 和 WSL 实机 shell、真实模型处理、已休眠 Agent 的进程重启仍待专项验证。
- 下一步：用独立平台补充实机验收。

### 2026-12-06 修订阶段 1 CLI 实现并验证本地与 SSH 闭环

- 本轮目标：处理工作区评审中的阶段 1 项目归属、只读配置、结果完整性、远端隔离、超时和命令路由问题。
- 完成内容：显式项目查询只输出选中项目，补齐侧栏组继承和选择器往返。主机结果包含工作区路径，截断及目录错误可被调用方识别。配对探测先在共享 CLI 传输上验证可达性，连接失败只返回降级信息。
- 代码或文档变更：阶段 1 CLI 与共享模块、CLI 传输 seam、命令指南、输出契约和本地及 SSH 验收规格。
- 验证证据：工作区的 `.docs/cross-host-project-sessions-ui-validation/2026-12-06/evidence/results.md`。经 SSH 启动第二个真实 orcad，完成显式项目查询、配对目录发现、配对配置文件字节对照、执行活跃行生成的原生发信命令、跨机回复及远端断联部分结果。活跃状态由本地测试程序提供。
- 未解决问题：桌面手动断开状态在其进程内维护，纯 CLI 使用单次认证探测得到本次连接结果。桌面 SSH 桥接、Windows/WSL 的实际 shell 执行和真实 Agent 唤醒仍需专项验证。现有传输安全握手可能更新独立的 E2EE 状态，配对清单内容的只读证据见验证记录。
- 下一步：以本轮验证记录为实施交付依据，单向 NAT 反向协作继续按单独阶段实施。

### 2026-12-05 完成阶段 1 纯 CLI 闭环实现与单测门禁验证

- 本轮目标：按 D-008（零 `src/main/` 改动）实现阶段 1 `orca project sessions` 纯 CLI 聚合与跨主机命令渲染闭环，同步更新 `skill-guides/orca-cli.md` 与 fork 治理登记
- 完成内容：1) 在 `src/shared/file-access/workspace-cwd-containment.ts` 与 `src/shared/cross-host-project-sessions/` 实现路径包含、安全服务器选择器、六字段复合键防碰撞归并、托管 SSH 折叠与会话路由；2) 在 `src/cli/cross-host-project-sessions/` 及 9 处纯 CLI seam 实现共享 10s 主截止（含重启等待）、`skipUsageRecord`、并发池=4 配对扇出、命令注册与跨平台/SSH shell 渲染；3) 补充 4 组单测并更新 `skill-guides/orca-cli.md`、`bundled-skill-guides.ts`、`fork-features.jsonc` 与 `architecture-policies.jsonc`
- 验证证据：Stage 1 5 个测试文件 19 项单测通过；`pnpm tc:cli` 与 `pnpm tc:node` 通过；`git diff` 零 `src/main/` 改动

#### 代码或文档变更

- src/shared/file-access/workspace-cwd-containment.ts
- src/shared/cross-host-project-sessions/
- src/cli/cross-host-project-sessions/
- src/cli/runtime/{client.ts,connection/types.ts,connection/runtime-restart-wait.ts,connection/transport.ts,connection/local-runtime-send.ts}
- src/cli/workspace-selection/caller-cwd-containment.ts
- src/cli/arguments/shell-command-quote.ts
- src/cli/specs/index.ts
- src/cli/dispatch/handler-group-manifest.ts
- skill-guides/orca-cli.md
- src/cli/skills/bundled-skill-guides.ts
- config/fork-features.jsonc
- config/architecture-policies.jsonc
- .gitignore

#### 验证证据

- Stage 1 5 个测试文件 19 项单测 PASS；`pnpm tc:cli` / `pnpm tc:node` PASS；全量仓库门禁校验见最终回报

#### 未解决问题

- 阶段 1 真实 SSH/配对主机端到端验收尚未执行；阶段 2（单向 NAT 反向感知与协作）将在独立后续 PR 实施

#### 下一步

- 向用户汇报阶段 1 交付与验证证据，按用户指令决定是否执行真机验收或推进阶段 2

### 2026-12-05 修复 work-review 全部 16 项问题并同步基线与需求文档

- 本轮目标：按用户确认（D13）与 work-review 反证保留的 9 项阻塞 + 7 项重要问题完成方案与需求修订，准备进入复审
- 完成内容：1) 更新 baseline.md(D13) 与 requirements 消除待确认矛盾并收口桌面授权与受控 Worker 文案；2) 清理方案 §12 评审过程、保留带 parentPaneKey 独立会话、补 ssh.getState 与原始分区 isSelf、扩展六字段复合键防无 remote 撞键、取消缺字段推断 exited、厘清 --environment/--pairing-code/listClientSessions 契约、改用 projectSetHash+readyOnly 事件驱动缓存并 fail-closed、补齐 reasonCode 落库与 client_reply 续信租约及撤权结案、抽离共享 serverSelector 与显式 shell 转义、修正回复/脚本/验证目录示例
- 验证证据：validate_task.py PASS; check:fork-docs PASS

#### 代码或文档变更

- docs/issue/跨主机项目会话感知与协作/baseline.md
- docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md
- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.md
- docs/issue/跨主机项目会话感知与协作/journal.md

#### 验证证据

- validate_task.py PASS; check:fork-docs PASS

#### 未解决问题

- 无

#### 下一步

- 执行 work-review 复审验证 16 项修复闭环

### 2026-12-05 按二轮三路评审与用户拍板完成技术方案终稿与需求文档同步定板

- 本轮目标：清零二轮三路评审全部 6 项 P0、15 项 P1 及 P2 建议，同步收口需求文档，形成可直接开工的定板方案（本轮不写代码）
- 完成内容：1) 阶段 1 修正真实 AgentStatusState、ORCA_AGENT_SESSION_ID、旧机 hasLivePty 兼容、四字段复合键预编码、shared 路径抽离、托管 SSH/WSL/Folder 锚点顺序、limit=2000、budget_exhausted、SSH 远端平台转义及全部边界契约；2) 阶段 2 定板桌面端设置开关（补齐前端实现设计）、Mini 侧出机前交集过滤、收件人项目级 admits 校验、异步提交后 ACK、client_reply 撤权、60s 单监听租约、完整 RPC 响应体与结构化拒信码；3) 同步更新需求文档 REQ-001~004 与全部 4 项未决问题为 resolved
- 验证证据：`validate_task.py` PASS；`pnpm run check:fork-docs` PASS

#### 代码或文档变更

- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.md
- docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md
- docs/issue/跨主机项目会话感知与协作/journal.md

#### 验证证据

- `validate_task.py docs/issue/跨主机项目会话感知与协作`：PASS（`files=6 req=4 tc=0 decisions=6 strict=false`）
- `pnpm run check:fork-docs`：PASS

#### 未解决问题

- 无

#### 下一步

- 待用户通知启动编码时，先在 Fartown/orca 建 Issue、切分支并实施阶段 1 纯 CLI 闭环

### 2026-12-05 完成精简统一版技术方案定稿与新一轮三路独立评审

- 本轮目标：收口简化技术方案（阶段 1 纯 CLI 聚合 + 阶段 2 轻量复用 client-asks），完成 Claude/TRAE/Codex 三路独立评审并汇总仲裁
- 完成内容：1) 重写主方案为精简统一版并归档旧 Hub 子方案（D-005）；2) 并行完成 A(Claude)/B(TRAE)/C(Codex) 三路独立源码核验评审并全部成功返回；3) 汇总仲裁产出新版评审报告，识别 6 项 P0 与 15 项 P1 问题及 2 项需决策分歧
- 验证证据：validate_task.py PASS; check:fork-docs PASS; 三路评审退出码均为 0

#### 代码或文档变更

- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.md
- docs/issue/跨主机项目会话感知与协作/solutions/项目协作hub与两跳中继子方案.md
- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.review.md
- docs/issue/跨主机项目会话感知与协作/journal.md

#### 验证证据

- validate_task.py PASS; check:fork-docs PASS; 三路评审退出码均为 0

#### 未解决问题

- 无

#### 下一步

- 根据用户对关键分歧与阶段 2 授权入口的裁决，逐项修复 P0/P1 后定板进入阶段 1 编码

### 2026-12-04 完成三路技术方案评审并输出 Phase 1 修订终稿与 Phase 2 重构子方案

- 本轮目标：按三路评审结论彻底解决所有 P0/P1/P2 问题，沉淀可直接开工的 Phase 1 方案终稿与 Phase 2 独立子方案
- 完成内容：1) 完成 Claude/TRAE/Codex 三路独立评审并落盘评审报告；2) 修订主方案为 Phase 1 终稿（改用 MobileDesktopRelayHosts + OrchestrationEnvironmentTransport 底座、补齐复合键防 repoId 碰撞、SSH cwd 归属、CLI 侧本机转义、强类型 Zod 与 rpc-params-catalog 门禁、性能容量、监控与可判定验收矩阵）；3) 拆出 Phase 2 独立子方案纳入全部 6 项 P0 修复基线（私有库/sidecar/能力协商/两跳状态机/client-asks 复用对照）
- 验证证据：`validate_task.py` PASS；`pnpm run check:fork-docs` PASS

#### 代码或文档变更

- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.review.md
- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.md
- docs/issue/跨主机项目会话感知与协作/solutions/项目协作hub与两跳中继子方案.md
- docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md
- docs/issue/跨主机项目会话感知与协作/journal.md

#### 验证证据

- `python3 ~/.claude/skills/task-leader/scripts/validate_task.py docs/issue/跨主机项目会话感知与协作`：PASS（`files=6 req=4 tc=0 decisions=4 strict=false`）
- `pnpm run check:fork-docs`：PASS

#### 未解决问题

- 无

#### 下一步

- 待用户最终拍板确认 Phase 1 终稿口径后，创建 Fartown/orca Issue 与特性分支进入 Phase 1 编码及 Test Case 编写

### 2026-11-28 完成代码调研、需求建档与技术方案主稿

- 本轮目标：按 task-leader 与 technical-solution-writing 流程完成跨主机项目会话感知与协作的调研、需求澄清与详细技术方案
- 完成内容：初始化 docs/issue/跨主机项目会话感知与协作/，完成当前实现与代码 Review 调研文档、REQ-001~004 需求文档（覆盖本地与 SSH/远端场景）及完整技术方案主稿（含复用评估、Zod RPC 契约、Mermaid 交互/动线图、机器归属矩阵与开发环境约定）
- 验证证据：`validate_task.py` PASS；`pnpm run check:fork-docs` PASS

#### 代码或文档变更

- docs/issue/跨主机项目会话感知与协作/journal.md
- docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md
- docs/issue/跨主机项目会话感知与协作/research/current-implementation.md
- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.md

#### 验证证据

- `python3 ~/.claude/skills/task-leader/scripts/validate_task.py docs/issue/跨主机项目会话感知与协作`：PASS（`files=4 req=4 tc=0 decisions=2 strict=false`）
- `pnpm run check:fork-docs`：PASS

#### 未解决问题

- 首期范围（先交付 Phase 1 还是 Phase 1+2 同期交付）、同名项目默认归并口径、发现结果是否默认附带只读 `readCommand`、Phase 2 Hub 授权开关存放位置待用户拍板（见需求文档 §8 与方案文档 §2.3）

#### 下一步

- 进行技术方案评审（可选启动 tech-solution-review 三路评审），由用户拍板 4 项未决问题并创建 Fartown/orca Issue 后进入 Phase 1 实现

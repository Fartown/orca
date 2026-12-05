---
title: '跨主机项目会话感知与协作'
slug: '跨主机项目会话感知与协作'
status: designing
created: 2026-11-28
updated: 2026-12-05
external_ids: ['Fartown/orca#186']
---

# 跨主机项目会话感知与协作 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                           | 状态             | 说明                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 需求     | [requirements/跨主机项目会话感知与协作.md](requirements/跨主机项目会话感知与协作.md)           | ready            | 原始事实、REQ-001~004（含本地与SSH/远端场景）及未决问题                                                                   |
| 交互     | -                                                                                              | not-required     | 纯 CLI 与主进程 RPC/编排能力，无新增 UI 交互变更                                                                          |
| 调研     | [research/current-implementation.md](research/current-implementation.md)                       | ready            | 多主机项目归并、CLI 发现缺陷与 Peer Mail 现状代码调研                                                                     |
| 方案     | [solutions/跨主机项目会话感知与协作技术方案.md](solutions/跨主机项目会话感知与协作技术方案.md) | ready            | 终稿定板：阶段 1 纯 CLI 聚合（0 主进程改动）+ 阶段 2 桌面端授权开关与复用 client-asks（已逐项清零二轮三路评审全部 P0/P1） |
| 方案     | [solutions/项目协作hub与两跳中继子方案.md](solutions/项目协作hub与两跳中继子方案.md)           | superseded       | 已由 D-005 取代的历史重型 Hub/两跳子方案存档                                                                              |
| 交接     | [handoff.md](handoff.md)                                                                       | ready            | 阶段 1/阶段 2 实施交接文档，汇总锁定决策、模块蓝图、独立评审避坑清单与 7 类验收矩阵                                       |
| 测试用例 | -                                                                                              | pending-decision | 方案已定板并交接实施，代码 PR 阶段补充本地与 SSH 场景 Test Case                                                           |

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

### 2026-12-05 归档终稿方案并产出实施交接文档（关联 Issue Fartown/orca#186）

- 本轮目标：在 `Fartown/orca` 创建追踪 Issue，切出仅包含定板方案与交接文档的分支并提交 PR，不合入未通过独立评审的阶段 1 试作代码，便于后续由其他实现者直接接手开发
- 完成内容：1) 创建 GitHub Issue `Fartown/orca#186` 并写入 `journal.md` 的 `external_ids`；2) 沉淀 `handoff.md` 实施交接文档（涵盖必读文档顺序、D1～D14 锁定决策红线、阶段 1 模块蓝图与 Seam 清单、前期试作经三路独立 Codex 评审证实的 23 项避坑要点、阶段 2 实施蓝图及 7 类真机/跨主机验收矩阵）；3) 在干净分支 `docs/cross-host-project-sessions-design` 仅提交方案与治理登记（零源码改动）
- 验证证据：`oxfmt --check`、`node config/scripts/check-fork-features.mjs`、`node config/scripts/check-architecture-policies.mjs`、`node config/scripts/check-fork-docs.mjs`、`validate_task.py` 均通过

#### 代码或文档变更

- docs/issue/跨主机项目会话感知与协作/handoff.md
- docs/issue/跨主机项目会话感知与协作/journal.md
- docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md
- docs/issue/跨主机项目会话感知与协作/baseline.md
- docs/issue/跨主机项目会话感知与协作/research/current-implementation.md
- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.md
- docs/issue/跨主机项目会话感知与协作/solutions/跨主机项目会话感知与协作技术方案.review.md
- docs/issue/跨主机项目会话感知与协作/solutions/项目协作hub与两跳中继子方案.md
- docs/issue/README.md
- config/fork-features.jsonc
- config/architecture-policies.jsonc
- .gitignore

#### 验证证据

- `oxfmt --check`、`check-fork-features.mjs`、`check-architecture-policies.mjs`（34 套策略）、`check-fork-docs.mjs` 与 `validate_task.py`（`files=8 req=4 tc=0 decisions=8`）均在纯文档分支 `docs/cross-host-project-sessions-design` 执行通过

#### 未解决问题

- 阶段 1 纯 CLI 代码实现（含规避 `handoff.md` §4 的 23 项已证实问题）与 7 类真机/跨主机实测待接手方在独立实现 PR 中完成
- 阶段 2 单向 NAT 反向感知与协作待阶段 1 完成后在独立后续 PR 实施

#### 下一步

- 合入本方案 PR 后，由接手方阅读 `docs/issue/跨主机项目会话感知与协作/handoff.md` 从 `fork/integration` 新开分支实施阶段 1

### 2026-12-05 完成阶段 1 纯 CLI 试作与三路独立代码评审（未随方案 PR 提交）

- 本轮目标：按 D-008（零 `src/main/` 改动）在本地工作区试作阶段 1 `orca project sessions` 纯 CLI 聚合，并执行三路独立 Codex `work-review` 与反证复核
- 完成内容：完成阶段 1 本地试作后经独立评审证实 14 项阻塞、8 项重要与 1 项命名问题；按用户指示不提交试作代码，全部已证实避坑点已沉淀至 `handoff.md` §4
- 验证证据：三路独立 Codex 评审与反证复核报告留存本地 `.docs/work-review/跨主机项目会话感知与协作/20261205-113000/review.md`，关键结论已摘入 `handoff.md`

#### 代码或文档变更

- 本记录仅对应本地试作与评审，未合入本方案 PR

#### 验证证据

- 本地评审结论：打回（22 条已证实阻塞/重要问题 + 1 条命名规范问题，详情沉淀于 `handoff.md` §4）

#### 未解决问题

- 23 项评审发现由接手方在阶段 1 正式实现 PR 中规避并验证

#### 下一步

- 见上一条交接记录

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

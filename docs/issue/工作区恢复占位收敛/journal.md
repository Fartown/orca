---
title: 工作区恢复占位收敛
document_type: journal
status: testing
created: 2026-10-30
updated: 2026-12-10
---

# 工作区恢复占位收敛

## 1. 关键文档链接

| 类型     | 文档                                      | 状态         | 说明                               |
| -------- | ----------------------------------------- | ------------ | ---------------------------------- |
| 需求     | [恢复与收敛](requirements/requirement.md) | ready        | 本地、SSH、数据保留                |
| 交互     | -                                         | not-required | 保留现有布局和工作区入口           |
| 调研     | -                                         | not-required | 已有只读诊断和现有源码回放证据     |
| 方案     | -                                         | not-required | 复用现有恢复占位构建和主机目录接线 |
| 测试用例 | [恢复与目录](tests/cases/恢复与目录.md)   | ready        | 覆盖 REQ-2001 至 REQ-2003          |

| 测试执行 | [本地与SSH](tests/runs/2026-10-30-本地与SSH.md) | completed | 隐藏实例、实际目录、重启与SSH认证转发 |

## 2. 决策点记录

### D-001 只对实际内容创建恢复占位

- 日期：2026-10-30。
- 背景：历史选择字段生成无内容占位。
- 备选项：仅隐藏 Unknown；按恢复内容及成功主机目录收敛。
- 最终决定：采用后者，保留编辑内容和既有 host 归属。
- 原因：修复重复产生链路，避免删除用户内容。
- 影响范围：REQ-2001、REQ-2002、REQ-2003；恢复文件、主机目录接线和功能拥有模块。
- 机器归属：客户端只读写自身会话和恢复容器；执行主机继续拥有项目目录、工作区文件及进程。无新端口、环境变量、配置、服务或协议；沿用连接层可达结论和既有 RPC。

## 3. 开发记录

### 2026-11-21 上游同步到 fa60d0a566（testing）

- 本轮目标：`fork/integration` 从 `e723de1bfd` 合入上游到 `fa60d0a566`（四次合并：`22afb84f6a`、`9c3b42f644`、`d725f407e8`、`31df22fb1a`），保持恢复占位只按实际内容创建、按在线主机目录收敛。
- 完成内容：本功能没有合并冲突。上游把 `workspace-terminal-hydration.ts` 搬到 `store/terminals/hydration/`，接缝内容原样在；`workspace-record-selectors.ts` 被上游拆走，接缝文件 `all-host-repo-catalog-actions.ts`、`runtime-repo-catalog-actions.ts` 里 `selectWorktreesByRepo` 的导入改到 `../workspaces/catalog/workspace-record-fields`（文件位置与 mustContain 不变）。checks 原来顺带跑的 5 个上游测试（`workspace-terminal-placeholders`、`workspace-session-host-persistence`、`workspace-session-ssh-partition-ownership`、`repos-all-hosts`、`repos-catalog-reconciliation`）被上游删除（#41057、#38845、#39451），fork 从未改过它们，checks 只留功能自有目录。
- 代码或文档变更：`config/fork-features.jsonc` 接缝 1 条换路径；checks 去掉上述 5 个已删测试路径；`dependsOn` 4 条换路径，`workspace-record-selectors.ts` 换成 `src/renderer/src/store/workspaces/catalog/workspace-record-fields.ts`。合并后没有本功能的单独修复提交。新棘轮基线未登记本功能条目。
- 验证证据：登记 checks 2 文件 7 项通过（`/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/sync-checks-run3.log`）；登记改动依据见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/phase2-F.tsv`、`decisions.tsv`；最终门禁见 `/Users/bytedance/dev/orca/.docs/upstream-sync/2026-11-20/final-gates.log`。真机抽查（`/Users/bytedance/dev/orca/.docs/upstream-sync-ui-validation/2026-11-21/README.md`）未覆盖本功能，本机与 SSH 都没有做。
- 未解决问题：checks 少了 5 个上游测试后，本功能只剩自有目录 7 项单测守护；同步后的构建没有做本机或 SSH 恢复占位的真机复验。
- 下一步：下次真机回归时按「恢复与目录」用例补本机与 SSH 各一轮。

### 2026-10-30 实现与验收（testing）

- 本轮目标：阻止历史记录复活占位，完成主机范围收敛和数据保留验证。
- 完成内容：内容筛选和成功目录接线；复用既有占位构建和 workspace selector；保留原 repo 对象及其名称、元数据与主机归属；补齐本地、SSH 和重启验证；SSH 验证脚本使用跨平台 process-host 封装，重跑通过。
- 代码或文档变更：功能拥有模块、三个上游接缝、注册和架构策略、需求、设计、用例及 Test Run。
- 验证证据：141 项回归、四目标类型检查、三项本地化、架构/功能/文档/代码质量与相关 ratchet；本地隐藏 Electron 两项、真实 SSH TCP 转发一项通过；原截图数据回放 Unknown 3→0。完整证据见 Test Run。
- 未解决问题：原主机不再登记项目时，文件访问仍按既有提示降级；用户当前运行的正式包尚未更新。
- 下一步：提交 PR，推进 CI 全绿并按 fork 流程合入；正式包交付后继续验证用户运行态。

### 2026-10-30 登记（implementing）

- 本轮目标：按 fork 流程修复重复 Unknown。
- 完成内容：从最新 Fartown/fork/integration 创建独立 worktree，完成根因与保留边界核对。
- 代码或文档变更：功能、接缝与架构登记，需求和用例。
- 验证证据：既有 .docs/unknown-sidebar-ui-validation/2026-10-30/ 中的运行中快照与三组 Unknown 离线回放。
- 未解决问题：实现和本地、SSH 真机验收待完成。
- 下一步：实现、门禁、PR 与 CI。

### 2026-12-10 同步上游后 5 个上游测试失败的修复（Fartown/orca#241，testing）

- 本轮目标：2026-12-10 同步上游后，集成分支上 5 个上游测试文件失败，逐个查清并修复。
- 完成内容：
  - 本功能的行为回归：上游新增了「被替换的 WSL 发行版残留行」清理，靠主机项目列表里没有该项目来判定；本功能的恢复逻辑先运行，给已迁移的项目补了占位项目，上游就不再清理。改为 WSL 迁移记录指向本主机的项目不保留行、不补占位，交给上游清理；其他主机的恢复行为不变。
  - 更新源接缝（集成分支自动出包）：fork 的更新源函数是 async，让默认预检晚一个微任务，上游「关闭更新时取消进行中的预检」测试失败。非集成构建改为同步调用默认预检。
  - 三个上游测试按 fork 的既定行为调整并登记为接缝：行号链接测试按「不强制切源码」断言（Markdown 链接阅读器）；注册测试和外壳测试各补一个 fork 挂载点的替身（聊天视图恢复、本地任务）。
- 代码或文档变更：`src/renderer/src/workspace-session-recovery/restored-workspace-catalog.ts`、`src/main/integration-builds/integration-update-feed.ts`、三个上游测试文件；`config/fork-features.jsonc`、`config/architecture-policies.jsonc` 登记接缝和依赖。按功能分提交。
- 验证证据：5 个测试文件 19 项全过；相关功能测试 35 个文件 199 项全过；`pnpm run typecheck:ci`、`check:fork-features`、`check:architecture-policies` 通过。
- 未解决问题：WSL 残留清理只有单元测试覆盖，本机没有 Windows 环境做真实验证。本地任务下线合入时，外壳测试里那条替身和登记要一并删除。
- 下一步：合入。
